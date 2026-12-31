'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const state = { nodes: new Map(), groups: [], edges: [], selected: null, initial: null, buttons: new Map(), groupById: new Map() };
  const titleCase = value => String(value || 'concept').replace(/^./, c => c.toUpperCase());
  const element = (tag, cls, value) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (value !== undefined) e.textContent = value;
    return e;
  };
  const getJSON = async path => {
    const response = await fetch(path, { cache: 'no-cache' });
    if (!response.ok) throw new Error(path + ': HTTP ' + response.status);
    return response.json();
  };
  const neighbours = id => {
    const result = new Map();
    for (const edge of state.edges) {
      const target = edge.sourceId === id ? edge.targetId : edge.targetId === id ? edge.sourceId : null;
      if (target === null || target === id || !state.nodes.has(target)) continue;
      if (!result.has(target)) result.set(target, []);
      result.get(target).push(edge);
    }
    return result;
  };
  function writeHash() {
    // Use a real URL so copy/paste, refresh and browser history work.
    const hash = '#' + encodeURIComponent(state.selected);
    if (location.hash !== hash) history.pushState(null, '', hash);
  }
  function hashId() {
    try { return decodeURIComponent(location.hash.slice(1)); } catch { return ''; }
  }
  function buildGroups() {
    const container = $('groups');
    container.replaceChildren();
    for (const group of state.groups) {
      const section = element('section', 'group');
      section.dataset.group = group.id;
      const heading = element('h3', '', group.name);
      heading.id = 'group-' + group.id;
      section.setAttribute('aria-labelledby', heading.id);
      section.append(heading);
      for (const id of group.members) {
        const node = state.nodes.get(id);
        if (!node) continue;
        const button = element('button', 'node', node.name);
        button.type = 'button';
        button.dataset.id = id;
        button.setAttribute('aria-pressed', 'false');
        button.append(element('span', 'node-type', titleCase(node.type)));
        button.addEventListener('click', () => select(id, true));
        section.append(button);
        state.buttons.set(id, button);
      }
      container.append(section);
    }
  }
  function applyFilter() {
    const q = $('search').value.trim().toLocaleLowerCase('en-GB');
    const type = $('type').value;
    let count = 0;
    for (const [id, node] of state.nodes) {
      const visible = (!type || node.type === type) && (!q || [node.name, node.definition, node.short_description, node.type, state.groupById.get(id)].join(' ').toLocaleLowerCase('en-GB').includes(q));
      state.buttons.get(id).hidden = !visible;
      if (visible) count++;
    }
    for (const section of $('groups').children) section.hidden = !section.querySelector('.node:not([hidden])');
    $('results').textContent = count === state.nodes.size ? 'Select an entry to explore its connections.' : count + ' of ' + state.nodes.size + ' entries match' + (count ? '.' : ' — try another search or reset.');
    if (state.buttons.get(state.selected)?.hidden) $('results').textContent += ' Selected entry remains in the detail panel.';
    scheduleDraw();
  }
  function relationshipText(edge) {
    const source = state.nodes.get(edge.sourceId).name;
    const target = state.nodes.get(edge.targetId).name;
    if (edge.type === 'partOf') return source + ' is part of ' + target;
    if (edge.type === 'relatedTo') return source + ' → ' + target;
    return source + ' · ' + edge.type + ' · ' + target;
  }
  function showDetail(node, adjacent) {
    $('selected-category').textContent = titleCase(node.type) + ' · ' + state.groupById.get(node.id);
    $('selected-name').textContent = node.name;
    $('definition').textContent = node.definition;
    $('article').href = node.canonicalUrl;
    $('markdown').href = '../' + node.markdown;
    $('json').href = '../' + node.record;
    $('share-status').textContent = '';
    $('related-count').textContent = adjacent.size + (adjacent.size === 1 ? ' direct connection' : ' direct connections');
    const list = $('connections');
    list.replaceChildren();
    const entries = [...adjacent.entries()].sort((a,b) => state.nodes.get(a[0]).name.localeCompare(state.nodes.get(b[0]).name, 'en-GB'));
    for (const [id, edges] of entries) {
      const card = element('article', 'connection');
      const button = element('button', '', state.nodes.get(id).name + ' ↗');
      button.type = 'button';
      button.setAttribute('aria-label', 'Explore ' + state.nodes.get(id).name);
      button.addEventListener('click', () => {
        // Reveal a filtered neighbour before moving keyboard focus to it.
        if (state.buttons.get(id).hidden) { $('search').value = ''; $('type').value = ''; }
        select(id, true);
        state.buttons.get(id).focus({preventScroll:true});
        $('detail').scrollIntoView({block:'nearest'});
      });
      card.append(button);
      // Prefer the selected record's own description; preserve a structural
      // relationship even when its direction is incoming.
      const ordered = [...edges].sort((a,b) => Number(b.type === 'partOf') - Number(a.type === 'partOf') || Number(b.sourceId === node.id) - Number(a.sourceId === node.id));
      const primary = ordered[0];
      if (primary.type !== 'relatedTo' || primary.sourceId !== node.id) card.append(element('p', 'direction', relationshipText(primary)));
      card.append(element('p', '', primary.description || 'Editorial association in the knowledge dataset.'));
      // Keep additional distinct typed relations visible, without duplicating reciprocal relatedTo text.
      const shownTypes = new Set([primary.type]);
      for (const edge of ordered.slice(1)) {
        if (shownTypes.has(edge.type)) continue;
        if (primary.type === 'partOf' && edge.type === 'relatedTo') continue;
        shownTypes.add(edge.type);
        card.append(element('p','direction',relationshipText(edge)),element('p','',edge.description || 'Editorial association.'));
      }
      list.append(card);
    }
    if (!entries.length) list.append(element('p', 'status', 'No direct connections have been recorded yet.'));
    $('selection-status').textContent = node.name + ' selected. ' + adjacent.size + ' direct connections.';
  }
  function select(id, updateHash = false) {
    const node = state.nodes.get(id);
    if (!node) return;
    state.selected = id;
    const adjacent = neighbours(id);
    for (const [nid, button] of state.buttons) {
      button.classList.toggle('selected', nid === id);
      button.classList.toggle('related', nid !== id && adjacent.has(nid));
      button.classList.toggle('other', nid !== id && !adjacent.has(nid));
      button.setAttribute('aria-pressed', String(nid === id));
    }
    showDetail(node, adjacent);
    if (updateHash) writeHash();
    applyFilter();
  }
  let pending = 0;
  function scheduleDraw() {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(draw);
  }
  function draw() {
    const map = $('map'), svg = $('lines');
    svg.replaceChildren();
    const selected = state.buttons.get(state.selected);
    if (!selected || selected.hidden || !map.clientWidth || !map.clientHeight) return;
    const bound = map.getBoundingClientRect();
    svg.setAttribute('viewBox', '0 0 ' + bound.width + ' ' + bound.height);
    const origin = selected.getBoundingClientRect();
    const y1 = origin.top + origin.height/2 - bound.top;
    for (const [id, edges] of neighbours(state.selected)) {
      const target = state.buttons.get(id);
      if (!target || target.hidden) continue;
      const rect = target.getBoundingClientRect();
      const y2 = rect.top + rect.height/2 - bound.top;
      const originCentre = origin.left + origin.width/2;
      const targetCentre = rect.left + rect.width/2;
      const same = Math.abs(originCentre-targetCentre) < 25;
      const right = targetCentre > originCentre;
      const x1 = (same ? origin.left : right ? origin.right : origin.left) - bound.left;
      const x2 = (same ? rect.left : right ? rect.left : rect.right) - bound.left;
      const bend = same ? Math.max(1, Math.min(x1,x2)-8) : (x1+x2)/2;
      const path = document.createElementNS('http://www.w3.org/2000/svg','path');
      path.setAttribute('d', 'M '+x1+' '+y1+' C '+bend+' '+y1+', '+bend+' '+y2+', '+x2+' '+y2);
      path.setAttribute('fill','none');
      path.setAttribute('stroke','#9050bd');
      path.setAttribute('stroke-width','1.7');
      path.setAttribute('opacity','.75');
      if (edges.some(e=>e.type==='partOf')) path.setAttribute('stroke-dasharray','4 3');
      svg.append(path);
    }
  }
  async function init() {
    try {
      const [knowledge, relationships, config] = await Promise.all([getJSON('../knowledge.json'), getJSON('../relationships.json'), getJSON('groups.json')]);
      if (knowledge.datasetVersion !== relationships.datasetVersion) throw new Error('Dataset versions do not match.');
      if (!Array.isArray(knowledge.concepts) || !knowledge.concepts.length || !Array.isArray(relationships.relationships) || !Array.isArray(config.groups)) throw new Error('Invalid atlas dataset.');
      for (const node of knowledge.concepts) {
        if (state.nodes.has(node.id)) throw new Error('Duplicate knowledge ID: '+node.id);
        state.nodes.set(node.id,node);
      }
      for (const g of config.groups) {
        const members = [];
        for (const id of g.members) {
          if (!state.nodes.has(id)) continue;
          if (state.groupById.has(id)) throw new Error('Duplicate atlas assignment: '+id);
          state.groupById.set(id,g.name); members.push(id);
        }
        state.groups.push({...g,members});
      }
      const missing = [...state.nodes.keys()].filter(id=>!state.groupById.has(id));
      if (missing.length) {
        // Fail open for newly added records; editorial validation still requires an assignment.
        state.groups.push({id:'unassigned',name:'Uncategorised',members:missing});
        missing.forEach(id=>state.groupById.set(id,'Uncategorised'));
      }
      state.edges = relationships.relationships.filter(e=>state.nodes.has(e.sourceId)&&state.nodes.has(e.targetId)&&e.sourceId!==e.targetId);
      state.initial = state.nodes.has(config.defaultSelection) ? config.defaultSelection : state.nodes.keys().next().value;
      const pairs = new Set(state.edges.map(e=>[e.sourceId,e.targetId].sort().join('|')));
      $('release').textContent = state.nodes.size + ' knowledge entries · ' + pairs.size + ' connected pairs · Dataset v' + knowledge.datasetVersion;
      for (const type of [...new Set([...state.nodes.values()].map(n=>n.type))].sort()) {
        const option = element('option','',titleCase(type)); option.value=type; $('type').append(option);
      }
      buildGroups();
      $('atlas').hidden = false;
      select(state.nodes.has(hashId()) ? hashId() : state.initial);
      $('search').addEventListener('input',applyFilter);
      $('type').addEventListener('change',applyFilter);
      $('reset').addEventListener('click',()=>{
        $('search').value=''; $('type').value=''; select(state.initial,true);
      });
      $('share').addEventListener('click',async ()=>{
        const url = new URL(location.href); url.hash=encodeURIComponent(state.selected);
        try {
          await navigator.clipboard.writeText(url.href);
          $('share-status').textContent='Link copied.';
        } catch {
          // Clipboard may be disabled by browser policy; expose a selectable URL.
          window.prompt('Copy this concept link:',url.href);
        }
      });
      window.addEventListener('hashchange',()=>select(state.nodes.has(hashId()) ? hashId() : state.initial));
      window.addEventListener('popstate',()=>select(state.nodes.has(hashId()) ? hashId() : state.initial));
      new ResizeObserver(scheduleDraw).observe($('map'));
      window.addEventListener('resize',scheduleDraw);
    } catch (error) {
      console.error(error);
      $('release').textContent='Atlas unavailable';
      $('atlas').hidden=true;
      $('error').hidden=false;
      $('error').append('The knowledge data could not be loaded. Please refresh, or explore the ', element('a','','article directory'), '.');
      $('error').querySelector('a').href='../../';
    }
  }
  init();
})();
