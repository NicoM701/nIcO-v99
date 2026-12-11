import { crafts } from './crafts.js';

let steamRequest;
let expires = 0;
const sources = {
  inspekt: ['Inspekt', 'https://inspekt.gg/tools/cs2-inspect-link-viewer'],
  skinhub: ['SkinHub', 'https://skinhub.gg/inspect'],
  card: ['SteamInventory.gg', 'https://steaminventory.gg/tools/screenshot'],
};

function artwork(item, side = 'front') {
  const base = '/assets/loadout/' + item.slug;
  if (!item.renderer) return base + '.jpg';
  return base + '-' + side + '-v6.' + (item.renderer === 'inspekt' ? 'png' : 'webp');
}

function detailIcon(item, detail) {
  const badge = document.createElement('img');
  badge.alt = '';
  if (detail.icon) {
    badge.src = '/assets/loadout/' + detail.icon;
    return badge;
  }
  // The slab's nested sticker is visible in the studio render, unlike its catalog icon.
  const [x, y, size] = detail.crop;
  const frame = document.createElement('span');
  frame.className = 'accessory-detail';
  badge.src = artwork(item);
  badge.style.width = 2520 / size * 100 + '%';
  badge.style.left = (0.5 - x / size) * 100 + '%';
  badge.style.top = (0.5 - y / size) * 100 + '%';
  frame.append(badge);
  return frame;
}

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
  const credit = find('.render-credit');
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
    image.src = artwork(active, side);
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
    picture.dataset.renderer = item.renderer || 'card';
    picture.dataset.slug = item.slug;
    image.src = artwork(item, picture.classList.contains('back') ? 'back' : 'front');
    const [label, href] = sources[picture.dataset.renderer];
    credit.textContent = label + ' ↗';
    credit.href = href;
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
    find('.craft-details').replaceChildren(...item.details.map(detail => {
      const { label, count } = detail;
      const row = document.createElement('li');
      row.append(detailIcon(item, detail));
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
      thumb.src = artwork(item);
      const name = document.createElement('span');
      const type = document.createElement('small');
      type.textContent = item.variant ? item.type.replace(/^Souvenir /, '') + ' · ' + item.finish : item.type;
      name.append(type, item.variant || item.finish);
      const frame = document.createElement('div');
      frame.className = 'thumb-frame';
      frame.dataset.renderer = item.renderer || 'card';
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
    sheet.dataset.renderer = active.renderer || 'card';
    const views = active.renderer ? ['front', 'back'] : ['both sides'];
    sheet.replaceChildren(...views.map(side => {
      const full = document.createElement('img');
      full.src = artwork(active, side);
      full.alt = image.alt + ' · ' + side;
      return full;
    }));
    const accessory = active.details.find(d => /^(Charm|Sticker Slab):/.test(d.label));
    if (accessory) {
      const closeup = document.createElement('figure');
      closeup.className = 'render-accessory';
      const caption = document.createElement('figcaption');
      caption.textContent = accessory.label;
      if (active.charmTemplate) {
        const seed = document.createElement('small');
        seed.textContent = 'Charm template #' + active.charmTemplate;
        caption.append(seed);
      }
      closeup.append(detailIcon(active, accessory), caption);
      sheet.prepend(closeup);
    }
    dialog.showModal();
    dialog.scrollTop = 0;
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
