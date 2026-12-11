import { crafts } from './crafts.js';

let steamRequest;
let expires = 0;

export async function updateSteam(root) {
  if (!steamRequest || expires <= Date.now()) {
    expires = Date.now() + 5 * 60_000;
    steamRequest = fetch('/api/steam', { signal: AbortSignal.timeout(8000) })
      .then(response => response.ok ? response.json() : null)
      .catch(() => null);
  }
  const data = await steamRequest;
  if (!root.isConnected) return;
  const hours = root.querySelector('[data-hours]');
  if (hours && Number.isSafeInteger(data?.hours) && data.hours >= 0) {
    hours.textContent = data.hours.toLocaleString('en-US') + ' CS2 hours on v99';
  }
  return data?.items;
}

export function initLoadout(root) {
  const find = selector => root.querySelector(selector);
  const strip = find('.craft-strip');
  const picture = find('.craft-image');
  const image = picture.querySelector('img');
  const sides = root.querySelectorAll('[data-side]');
  const expand = find('.expand-grid');
  const teams = root.querySelectorAll('[data-team]');
  const dialog = find('.render-dialog');
  const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const status = find('.sync-status');
  let selection = crafts;
  let active = crafts[0];
  let matches;

  function showStatus() {
    const state = matches?.[active.slug];
    status.textContent = state === 'matched' ? 'Matched to my Steam inventory'
      : state === 'featured' ? 'In my Steam showcase · saved render'
      : state === 'changed' ? 'Saved craft · the current item has changed'
      : 'Saved craft · 11 Dec 2026';
  }

  function showSide(side) {
    picture.classList.toggle('back', side === 'back');
    sides.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.side === side)));
  }

  function revealSelection() {
    if (strip.classList.contains('expanded')) return;
    const button = strip.querySelector('[aria-pressed=true]');
    const { left, right } = button.getBoundingClientRect();
    const bounds = strip.getBoundingClientRect();
    // Scroll only the strip. scrollIntoView would also move the page under the pointer.
    if (left < bounds.left || right > bounds.right) {
      strip.scrollLeft += (left + right - bounds.left - bounds.right) / 2;
    }
  }

  function show(item) {
    active = item;
    const path = '/assets/loadout/' + item.slug + '.jpg';
    image.src = path;
    picture.classList.toggle('green-gem', item.charmTemplate === 12101);
    image.alt = item.type + ' | ' + item.finish;
    find('.craft-type').textContent = item.type;
    find('.craft-name').textContent = item.finish;
    find('.craft-wear').textContent = item.exterior;
    find('.craft-float').textContent = item.wear;
    find('.craft-pattern').textContent = item.pattern;
    const date = item.acquired || item.recorded;
    const time = find('.acquired time');
    find('.acquired dt').textContent = item.recorded ? 'In inventory by' : item.slug === 'm9' ? 'Unboxed' : 'Acquired';
    if (date) {
      time.dateTime = date;
      time.textContent = dateFormat.format(new Date(date));
    } else {
      time.removeAttribute('datetime');
      time.textContent = 'Unknown';
    }
    find('.inspect').href = 'steam://run/730//+csgo_econ_action_preview%20' + item.certificate;
    find('.inventory').href = 'https://steamcommunity.com/profiles/76561199070271898/inventory/#730_2_' + item.id;
    const current = document.createElement('b');
    current.textContent = String(selection.indexOf(item) + 1).padStart(2, '0');
    find('.position').replaceChildren(current, ' / ' + selection.length);
    find('.craft-details').replaceChildren(...item.details.map(({ label, count, icon }) => {
      const row = document.createElement('li');
      const badge = document.createElement('img');
      badge.src = '/assets/loadout/' + icon;
      badge.alt = '';
      if (item.charmTemplate === 12101 && label === 'Charm: Semi-Precious') badge.className = 'green-gem-icon';
      row.append(badge);
      if (count > 1) {
        const quantity = document.createElement('span');
        quantity.className = 'quantity';
        quantity.textContent = count + '×';
        row.append(quantity);
      }
      row.append(item.details.length >= 4 ? label.replace(/^Sticker: /, '') : label);
      if (item.charmTemplate && label.startsWith('Charm:')) {
        const seed = document.createElement('small');
        seed.textContent = '#' + item.charmTemplate;
        seed.title = 'Charm template';
        row.append(seed);
      }
      return row;
    }));
    for (const button of strip.children) {
      button.setAttribute('aria-pressed', String(button.dataset.slug === item.slug));
    }
    revealSelection();
    showStatus();
  }

  function filter(team) {
    teams.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.team === team)));
    selection = crafts.filter(c => team === 'all' || c.team === 'both' || c.team === team);
    strip.replaceChildren(...selection.map(item => {
      const button = document.createElement('button');
      button.dataset.slug = item.slug;
      button.title = [item.type, item.finish, item.variant].filter(Boolean).join(' | ');
      button.setAttribute('aria-label', button.title);
      const thumb = document.createElement('img');
      thumb.alt = '';
      thumb.loading = 'lazy';
      thumb.decoding = 'async';
      thumb.src = '/assets/loadout/' + item.slug + '.jpg';
      const name = document.createElement('span');
      const type = document.createElement('small');
      type.textContent = item.variant ? item.type.replace(/^Souvenir /, '') + ' · ' + item.finish : item.type;
      name.append(type, item.variant || item.finish);
      const frame = document.createElement('div');
      frame.className = 'thumb-frame';
      frame.classList.toggle('green-gem', item.charmTemplate === 12101);
      frame.append(thumb);
      button.append(frame, name);
      button.addEventListener('click', () => {
        show(item);
        if (find('.collection-heading').getBoundingClientRect().top < 54) {
          root.scrollIntoView({ block: 'start' });
        }
      });
      return button;
    }));
    show(selection.includes(active) ? active : selection[0]);
  }

  function step(direction) {
    show(selection[(selection.indexOf(active) + direction + selection.length) % selection.length]);
  }

  teams.forEach(button => button.addEventListener('click', () => filter(button.dataset.team)));
  root.querySelectorAll('[data-step]').forEach(button => {
    button.addEventListener('click', () => step(Number(button.dataset.step)));
  });
  sides.forEach(button => button.addEventListener('click', () => showSide(button.dataset.side)));
  function displayRender() {
    const sheet = dialog.querySelector('.render-sheet');
    sheet.classList.toggle('green-gem', active.charmTemplate === 12101);
    const full = sheet.querySelector('img');
    full.src = image.src;
    full.alt = image.alt;
    dialog.showModal();
  }
  picture.addEventListener('click', displayRender);
  find('.full-render').addEventListener('click', displayRender);
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
  expand.addEventListener('click', () => {
    const expanded = strip.classList.toggle('expanded');
    expand.setAttribute('aria-expanded', String(expanded));
    expand.querySelector('span').textContent = expanded ? 'Show less' : 'Show all';
    revealSelection();
  });
  root.addEventListener('keydown', event => {
    if (dialog.open || event.altKey || event.metaKey || event.ctrlKey || event.target.closest('.teams')) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      step(event.key === 'ArrowLeft' ? -1 : 1);
      if (strip.contains(event.target)) {
        strip.querySelector('[aria-pressed="true"]').focus({ preventScroll: !strip.classList.contains('expanded') });
      }
    }
  });

  let start;
  picture.addEventListener('touchstart', event => {
    start = event.touches.length === 1 ? event.touches[0] : null;
  }, { passive: true });
  picture.addEventListener('touchend', event => {
    if (!start) return;
    const dx = event.changedTouches[0].clientX - start.clientX;
    const dy = event.changedTouches[0].clientY - start.clientY;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      if (event.cancelable) event.preventDefault();
      step(dx < 0 ? 1 : -1);
    }
    start = null;
  }, { passive: false });

  filter('all');
  updateSteam(root).then(items => {
    if (!root.isConnected) return;
    matches = items;
    showStatus();
  });
}
