/**
 * WPL New Titles Gallery — shelf widget
 *
 * Reads from a static JSON file (produced on a schedule by a GitHub
 * Actions job, served via GitHub Pages) rather than a live backend.
 * GitHub Pages sends Access-Control-Allow-Origin: * on everything it
 * serves, so this uses a plain fetch() — no JSONP, no proxy, no CORS
 * workaround needed at all.
 *
 * Drop a container in your page:
 *   <div data-list="fiction"></div>
 *
 * By default each gallery renders, in order:
 *   1. a heading (the list's name)
 *   2. the cover shelf
 *   3. a row of period buttons ("New fiction added in November",
 *      "...October", "...September") that switch the shelf in place
 *   4. a "see all in the catalogue" link for the month being shown
 *
 * Opt-out classes on the container:
 *   class="hide-heading"   no heading
 *   class="hide-buttons"   no period buttons (shows the starting view only)
 *   class="hide-link"      no catalogue link
 * Combine as needed: class="hide-heading hide-buttons".
 *
 * Optional attributes:
 *   data-title="General fiction"   heading text (default: the list's name)
 *   data-noun="fiction"            word used in button/link text
 *                                  ("New ___ added in November")
 *   data-heading-level="3"         force h1–h6. By default the level is
 *                                  worked out automatically: one deeper
 *                                  than the nearest heading that comes
 *                                  before the gallery on the page
 *                                  (other galleries' own headings are
 *                                  ignored, so back-to-back galleries
 *                                  come out as peers). h2 if nothing
 *                                  precedes it.
 *   data-only-month="2"            start on last month (1, 2 or 3) instead
 *                                  of the current one
 *   data-months="2"                on graphicNovels/largeType only (the two
 *                                  shelves pre-computed that way): start on
 *                                  a combined two-month view, which also
 *                                  gets its own button. Ignored elsewhere.
 *   data-height="242"              cover height in px (default 180)
 *   data-visible="5"               roughly size the shelf to show about
 *                                  that many covers before scrolling
 *                                  (approximate — real covers vary)
 *   data-advance="single"          page one cover at a time instead of
 *                                  a screenful at a time
 *
 * Month names on the buttons assume the library's monthly SQL job has
 * suffix 1 = the previous calendar month (so in December, n2ew1 is
 * November). If that ever changes, adjust MONTH_LAG below.
 *
 * Free-text search (data-list="search ...") is still NOT supported —
 * there's no live backend to run an arbitrary query against.
 *
 * Load this script after the container, or defer it.
 */
(function () {
  const DATA_URL = 'https://winnipegpublibrary.github.io/winnipeg-ca-new-titles-gallery/data/new-titles.json';
  const SYNDETICS_CLIENT = 'winnip';
  const DEFAULT_COVER_HEIGHT = 180;
  const GAP_PX = 12;
  const TYPICAL_COVER_ASPECT = 0.68;

  // How many months back suffix 1 is from today's month. 1 means
  // "n2ew1 = last calendar month". See header comment.
  const MONTH_LAG = 1;
  const TIME_ZONE = 'America/Winnipeg';

  // Bootstrap 5 classes (present on winnipeg.ca) for the period
  // buttons — the selected one is "secondary", the rest "light".
  // Spacing and layout come from the gallery's own CSS (.nt-period-nav):
  // side by side while every label fits on one line, stacked otherwise.
  const BUTTON_BASE_CLASS = 'btn nt-period-btn';
  const BUTTON_ACTIVE_CLASS = 'btn-secondary';
  const BUTTON_INACTIVE_CLASS = 'btn-light';

  // Default heading text and the noun used in "New ___ added in ...".
  // Either can be overridden per gallery with data-title / data-noun.
  const LIST_LABELS = {
    fiction:             { title: 'Fiction', noun: 'fiction' },
    nonfiction:          { title: 'Non-fiction', noun: 'non-fiction' },
    biography:           { title: 'Biography', noun: 'biographies' },
    mystery:             { title: 'Mystery', noun: 'mysteries' },
    romance:             { title: 'Romance', noun: 'romance' },
    scifi:               { title: 'Science fiction', noun: 'science fiction' },
    inspirational:       { title: 'Inspirational fiction', noun: 'inspirational fiction' },
    genFiction:          { title: 'General fiction', noun: 'general fiction' },
    graphicNovels:       { title: 'Graphic novels', noun: 'graphic novels' },
    largeType:           { title: 'Large type', noun: 'large type books' },
    childrensFiction:    { title: 'Children\u2019s fiction', noun: 'children\u2019s fiction' },
    childrensNonfiction: { title: 'Children\u2019s non-fiction', noun: 'children\u2019s non-fiction' },
    pictureBooks:        { title: 'Picture books', noun: 'picture books' },
    youngAdult:          { title: 'Teen', noun: 'teen books' },
    audiobooks:          { title: 'Audiobooks', noun: 'audiobooks' },
    dvd:                 { title: 'DVDs', noun: 'DVDs' },
    musicCd:             { title: 'Music CDs', noun: 'music CDs' },
    videoGames:          { title: 'Video games', noun: 'video games' },
  };

  // Catalogue links in the data may still use SirsiDynix's own hostname
  // (older data files did). Send visitors to the City's hostname
  // instead — same Enterprise instance, same paths.
  function publicLink(url) {
    if (!url) return url;
    return url.replace(/^https?:\/\/winca\.ent\.sirsidynix\.net/i, 'https://catalogue.winnipeg.ca');
  }

  function coverUrl(isbn) {
    return 'https://secure.syndetics.com/index.aspx?isbn=' +
      isbn + '/MC.GIF&client=' + SYNDETICS_CLIENT;
  }

  const CHEVRON_LEFT =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" ' +
    'aria-hidden="true"><polyline points="15.9 4 6.9 12 15.9 20"></polyline></svg>';
  const CHEVRON_RIGHT =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" ' +
    'aria-hidden="true"><polyline points="8.1 4 17.1 12 8.1 20"></polyline></svg>';

  // ------------------------------------------------------------------
  // Options
  // ------------------------------------------------------------------

  function readOptions(container) {
    const heightPx = parseInt(container.getAttribute('data-height'), 10) || DEFAULT_COVER_HEIGHT;
    const visibleCount = parseInt(container.getAttribute('data-visible'), 10) || null;
    const advanceMode = container.getAttribute('data-advance') === 'single' ? 'single' : 'page';
    return { heightPx: heightPx, visibleCount: visibleCount, advanceMode: advanceMode };
  }

  function hasClass(container, name) {
    return container.classList.contains(name);
  }

  // ------------------------------------------------------------------
  // Month labels
  // ------------------------------------------------------------------

  // Today's year/month in Winnipeg, regardless of the visitor's own
  // clock zone, so the labels flip over at local midnight on the 1st.
  function currentYearMonth() {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: TIME_ZONE, year: 'numeric', month: 'numeric',
      }).formatToParts(new Date());
      let y = 0, m = 0;
      parts.forEach(function (p) {
        if (p.type === 'year') y = parseInt(p.value, 10);
        if (p.type === 'month') m = parseInt(p.value, 10);
      });
      if (y && m) return { year: y, month: m - 1 };
    } catch (e) { /* fall through to local time */ }
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  }

  function monthName(suffix) {
    const ym = currentYearMonth();
    const d = new Date(ym.year, ym.month - (suffix - 1) - MONTH_LAG, 1);
    return d.toLocaleString('en-CA', { month: 'long' });
  }

  // ------------------------------------------------------------------
  // Views (which slice of data a gallery can show)
  // ------------------------------------------------------------------

  // Returns the ordered list of views this gallery offers as buttons,
  // plus which one to start on. Data keys:
  //   'fiction'          suffix 1
  //   'fiction@2'        suffix 2 only
  //   'fiction@3'        suffix 3 only
  //   'graphicNovels:2'  suffixes 1+2 combined
  function buildViews(container, list) {
    const labels = LIST_LABELS[list] || { title: list, noun: 'titles' };
    const noun = container.getAttribute('data-noun') || labels.noun;

    const views = [];
    const months = parseInt(container.getAttribute('data-months'), 10) || 1;
    if (months === 2) {
      views.push({
        id: 'combined',
        dataKey: list + ':2',
        label: 'New ' + noun + ' added in ' + monthName(2) + ' and ' + monthName(1),
      });
    }
    [1, 2, 3].forEach(function (suffix) {
      views.push({
        id: 'm' + suffix,
        dataKey: suffix === 1 ? list : list + '@' + suffix,
        label: 'New ' + noun + ' added in ' + monthName(suffix),
        linkLabel: 'See all new ' + noun + ' added in ' + monthName(suffix) + ' in the catalogue',
      });
    });

    let startId = views[0].id;
    const onlyMonth = parseInt(container.getAttribute('data-only-month'), 10);
    if (onlyMonth >= 1 && onlyMonth <= 3) startId = 'm' + onlyMonth;

    return { views: views, startId: startId, noun: noun };
  }

  // ------------------------------------------------------------------
  // Heading level
  // ------------------------------------------------------------------

  function headingLevelOf(el) {
    const m = /^H([1-6])$/.exec(el.tagName);
    if (m) return parseInt(m[1], 10);
    const aria = parseInt(el.getAttribute('aria-level'), 10);
    return aria >= 1 && aria <= 6 ? aria : null;
  }

  // One level deeper than the closest heading that comes before this
  // gallery in the page. Headings belonging to other galleries are
  // skipped, so several galleries in a row all end up as peers under
  // the same section heading instead of nesting under each other.
  function autoHeadingLevel(container) {
    const forced = parseInt(container.getAttribute('data-heading-level'), 10);
    if (forced >= 1 && forced <= 6) return forced;

    const candidates = document.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"][aria-level]');
    let nearest = null;
    for (let i = 0; i < candidates.length; i++) {
      const h = candidates[i];
      if (container.contains(h)) continue;
      if (h.closest('.nt-gallery')) continue;
      // Only headings strictly before the gallery in document order.
      if (!(h.compareDocumentPosition(container) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
      nearest = h; // querySelectorAll is in document order, so keep the last match
    }
    if (!nearest) return 2;
    const level = headingLevelOf(nearest);
    return level ? Math.min(level + 1, 6) : 2;
  }

  function nextId(prefix) {
    window.__ntGalleryIdCounter = (window.__ntGalleryIdCounter || 0) + 1;
    return prefix + window.__ntGalleryIdCounter;
  }

  // ------------------------------------------------------------------
  // Layout scaffolding: heading / shelf / buttons / link
  // ------------------------------------------------------------------

  function buildScaffold(container, list) {
    const parts = { container: container };
    container.innerHTML = '';
    container.classList.add('nt-gallery');

    const opts = readOptions(container);
    container.style.setProperty('--nt-cover-height', opts.heightPx + 'px');

    if (!hasClass(container, 'hide-heading')) {
      const level = autoHeadingLevel(container);
      const labels = LIST_LABELS[list] || { title: list };
      const heading = document.createElement('h' + level);
      heading.className = 'nt-heading';
      heading.id = nextId('nt-heading-');
      heading.textContent = container.getAttribute('data-title') || labels.title;
      container.appendChild(heading);
      parts.heading = heading;
    }

    const shelfHost = document.createElement('div');
    shelfHost.className = 'nt-shelf-host';
    // Reserve the shelf's height up front so nothing below jumps when
    // covers arrive — unless the page author already set a height on
    // the outer div by hand, which is respected as-is.
    if (!container.style.minHeight && !container.style.height) {
      shelfHost.style.minHeight = (opts.heightPx + 33) + 'px';
    }
    container.appendChild(shelfHost);
    parts.shelfHost = shelfHost;

    if (!hasClass(container, 'hide-buttons')) {
      const nav = document.createElement('div');
      nav.className = 'nt-period-nav';
      nav.setAttribute('role', 'group');
      if (parts.heading) {
        nav.setAttribute('aria-labelledby', parts.heading.id);
      } else {
        nav.setAttribute('aria-label', 'Choose a month');
      }
      container.appendChild(nav);
      parts.nav = nav;
    }

    if (!hasClass(container, 'hide-link')) {
      const linkRow = document.createElement('div');
      linkRow.className = 'nt-catalogue-link';
      container.appendChild(linkRow);
      parts.linkRow = linkRow;
    }

    return parts;
  }

  // ------------------------------------------------------------------
  // Shelf
  // ------------------------------------------------------------------

  function applyVisibleWidth(track, heightPx, visibleCount) {
    if (!visibleCount || visibleCount < 1) return;
    const approxCoverWidth = heightPx * TYPICAL_COVER_ASPECT;
    const totalWidth = visibleCount * approxCoverWidth + (visibleCount - 1) * GAP_PX;
    track.style.maxWidth = Math.round(totalWidth) + 'px';
  }

  function buildShelf(container, shelfHost, items) {
    const opts = readOptions(container);

    shelfHost.innerHTML = '';
    const wrapper = document.createElement('div');
    wrapper.className = 'nt-shelf-wrapper';
    shelfHost.appendChild(wrapper);

    const track = document.createElement('div');
    track.className = 'nt-shelf';
    applyVisibleWidth(track, opts.heightPx, opts.visibleCount);
    wrapper.appendChild(track);

    // Each render gets a token, so covers still loading from a view
    // the visitor has already switched away from don't get appended
    // into the new view's shelf.
    const token = {};
    shelfHost.__ntRenderToken = token;

    items.forEach(function (item) {
      const a = document.createElement('a');
      a.href = publicLink(item.link);
      a.className = 'nt-shelf-item';
      a.title = item.title;

      const img = new Image();
      img.alt = item.title;

      img.onload = function () {
        if (shelfHost.__ntRenderToken !== token) return;
        // Syndetics returns a ~1x1 placeholder GIF when it has no
        // cover for the ISBN — leave those out.
        if (img.naturalWidth <= 1) return;
        a.appendChild(img);
        track.appendChild(a);
        updateArrows(wrapper, track);
      };
      img.onerror = function () { /* leave it out entirely */ };
      img.src = coverUrl(item.isbn);
    });

    addArrows(wrapper, track, opts.advanceMode);
  }

  function scrollByPage(track, direction, mode) {
    if (mode === 'single') {
      const items = Array.prototype.slice.call(track.querySelectorAll('.nt-shelf-item'));
      if (!items.length) return;
      const current = track.scrollLeft;
      const FUDGE = 2;

      if (direction > 0) {
        const nextItem = items.find(function (el) { return el.offsetLeft > current + FUDGE; });
        if (nextItem) track.scrollTo({ left: nextItem.offsetLeft, behavior: 'smooth' });
      } else {
        let target = items[0];
        for (let i = 0; i < items.length; i++) {
          if (items[i].offsetLeft < current - FUDGE) target = items[i];
          else break;
        }
        track.scrollTo({ left: target.offsetLeft, behavior: 'smooth' });
      }
      return;
    }

    track.scrollBy({ left: direction * track.clientWidth * 0.9, behavior: 'smooth' });
  }

  function updateArrows(wrapper, track) {
    const prev = wrapper.querySelector('.nt-shelf-arrow-prev');
    const next = wrapper.querySelector('.nt-shelf-arrow-next');
    if (!prev || !next) return;

    const maxScroll = track.scrollWidth - track.clientWidth;
    const overflows = maxScroll > 1;

    const setState = function (button, hidden) {
      button.setAttribute('data-hidden', hidden ? 'true' : 'false');
      button.disabled = hidden;
    };

    if (!overflows) {
      setState(prev, true);
      setState(next, true);
      return;
    }

    setState(prev, track.scrollLeft <= 0);
    setState(next, track.scrollLeft >= maxScroll - 1);
  }

  function addArrows(wrapper, track, advanceMode) {
    const prev = document.createElement('button');
    prev.type = 'button';
    prev.className = 'nt-shelf-arrow nt-shelf-arrow-prev';
    prev.setAttribute('aria-label', 'Scroll to previous titles');
    prev.innerHTML = CHEVRON_LEFT;
    prev.addEventListener('click', function () {
      scrollByPage(track, -1, advanceMode);
    });

    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'nt-shelf-arrow nt-shelf-arrow-next';
    next.setAttribute('aria-label', 'Scroll to next titles');
    next.innerHTML = CHEVRON_RIGHT;
    next.addEventListener('click', function () {
      scrollByPage(track, 1, advanceMode);
    });

    wrapper.insertBefore(prev, track);
    wrapper.appendChild(next);

    track.addEventListener('scroll', function () {
      updateArrows(wrapper, track);
    });
    updateArrows(wrapper, track);
  }

  const SKELETON_COUNT = 8;

  function renderSkeleton(container, shelfHost) {
    const opts = readOptions(container);
    shelfHost.innerHTML = '';

    const wrapper = document.createElement('div');
    wrapper.className = 'nt-shelf-wrapper';

    const track = document.createElement('div');
    track.className = 'nt-shelf';
    applyVisibleWidth(track, opts.heightPx, opts.visibleCount);
    for (let i = 0; i < SKELETON_COUNT; i++) {
      const ph = document.createElement('div');
      ph.className = 'nt-skeleton-item';
      track.appendChild(ph);
    }
    const spinner = document.createElement('span');
    spinner.className = 'nt-spinner';
    spinner.setAttribute('role', 'status');
    spinner.setAttribute('aria-label', 'Loading new titles');
    track.appendChild(spinner);

    wrapper.appendChild(track);
    shelfHost.appendChild(wrapper);
  }

  function showMessage(target, message) {
    target.innerHTML = '';
    const msg = document.createElement('div');
    msg.className = 'nt-shelf-message';
    msg.textContent = message;
    target.appendChild(msg);
  }

  // ------------------------------------------------------------------
  // Buttons and link
  // ------------------------------------------------------------------

  function renderButtons(parts, views, onSelect) {
    if (!parts.nav) return;
    parts.nav.innerHTML = '';
    parts.buttons = {};
    views.forEach(function (view) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = BUTTON_BASE_CLASS + ' ' + BUTTON_INACTIVE_CLASS;
      b.textContent = view.label;
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', function () { onSelect(view.id); });
      parts.nav.appendChild(b);
      parts.buttons[view.id] = b;
    });
  }

  function markSelected(parts, selectedId) {
    if (!parts.buttons) return;
    Object.keys(parts.buttons).forEach(function (id) {
      const b = parts.buttons[id];
      const on = id === selectedId;
      b.classList.toggle(BUTTON_ACTIVE_CLASS, on);
      b.classList.toggle(BUTTON_INACTIVE_CLASS, !on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  // Row layout only while every label fits on one line; otherwise
  // stack them one per line. Measured rather than guessed from screen
  // width, because the gallery can sit in a narrow box on a wide screen.
  function fitButtons(parts) {
    const nav = parts.nav;
    if (!nav || !nav.isConnected) return;
    nav.classList.remove('nt-period-nav--stacked');
    const buttons = nav.querySelectorAll('.nt-period-btn');
    let tooTight = false;
    for (let i = 0; i < buttons.length; i++) {
      if (buttons[i].scrollWidth > buttons[i].clientWidth + 1) {
        tooTight = true;
        break;
      }
    }
    nav.classList.toggle('nt-period-nav--stacked', tooTight);
  }

  // Re-check whenever the gallery's width changes (window resize, phone
  // rotation, sidebar collapsing) and once web fonts have loaded, since
  // a different font changes how wide the labels are.
  function watchButtonFit(parts) {
    if (!parts.nav) return;
    fitButtons(parts);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { fitButtons(parts); });
    }
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', function () { fitButtons(parts); });
      return;
    }
    let lastWidth = -1;
    new ResizeObserver(function (entries) {
      const width = Math.round(entries[0].contentRect.width);
      if (width === lastWidth) return;
      lastWidth = width;
      fitButtons(parts);
    }).observe(parts.container);
  }

  function renderLink(parts, view, entry) {
    if (!parts.linkRow) return;
    parts.linkRow.innerHTML = '';
    if (!view.linkLabel || !entry || !entry.catalogueUrl) return;
    const a = document.createElement('a');
    a.href = publicLink(entry.catalogueUrl);
    a.textContent = view.linkLabel;
    parts.linkRow.appendChild(a);
  }

  // ------------------------------------------------------------------
  // Data
  // ------------------------------------------------------------------

  // One shared fetch for the whole page, cached on window because each
  // <script> tag re-executes this file in its own closure.
  function getData() {
    if (!window.__ntGalleryDataPromise) {
      window.__ntGalleryDataPromise = fetch(DATA_URL, { cache: 'no-store' })
        .then(function (resp) {
          if (!resp.ok) throw new Error('HTTP ' + resp.status);
          return resp.json();
        });
    }
    return window.__ntGalleryDataPromise;
  }

  function entryFor(data, key) {
    const lists = (data && data.lists) || {};
    const entry = lists[key];
    return entry && entry.items && entry.items.length ? entry : null;
  }

  // ------------------------------------------------------------------
  // Init
  // ------------------------------------------------------------------

  function init(container) {
    const list = container.getAttribute('data-list') || 'fiction';

    if (list.toLowerCase().indexOf('search ') === 0) {
      showMessage(container, 'Custom search galleries aren\u2019t available right now.');
      return;
    }

    const parts = buildScaffold(container, list);
    const viewInfo = buildViews(container, list);
    let selectedId = viewInfo.startId;
    let loadedData = null;

    function show(id) {
      selectedId = id;
      markSelected(parts, id);
      if (!loadedData) return; // first render happens once data arrives

      const view = viewInfo.views.filter(function (v) { return v.id === id; })[0];
      const entry = entryFor(loadedData, view.dataKey);
      renderLink(parts, view, entry);
      if (!entry) {
        showMessage(parts.shelfHost, 'No new titles available right now.');
        return;
      }
      buildShelf(container, parts.shelfHost, entry.items);
    }

    // Buttons go in straight away (labels don't depend on the data),
    // so they don't pop in and shift the page once the data arrives.
    renderButtons(parts, viewInfo.views, show);
    markSelected(parts, selectedId);
    watchButtonFit(parts);
    renderSkeleton(container, parts.shelfHost);

    getData()
      .then(function (data) {
        loadedData = data;
        // Drop buttons for views that have nothing in them (e.g. a
        // sparse shelf with an empty month, or a combined view that
        // isn't pre-computed for this list).
        viewInfo.views.forEach(function (view) {
          if (!entryFor(data, view.dataKey) && parts.buttons && parts.buttons[view.id]) {
            parts.buttons[view.id].remove();
            delete parts.buttons[view.id];
          }
        });
        if (parts.nav && parts.buttons && Object.keys(parts.buttons).length < 2) {
          parts.nav.remove();
          parts.buttons = null;
        } else {
          fitButtons(parts); // fewer buttons may now fit in a row
        }
        // If the starting view turned out empty, fall back to the first
        // view that has titles.
        const startView = viewInfo.views.filter(function (v) { return v.id === selectedId; })[0];
        if (!entryFor(data, startView.dataKey)) {
          const firstWithData = viewInfo.views.filter(function (v) { return entryFor(data, v.dataKey); })[0];
          if (firstWithData) selectedId = firstWithData.id;
        }
        show(selectedId);
      })
      .catch(function (err) {
        if (parts.nav) parts.nav.remove();
        if (parts.linkRow) parts.linkRow.remove();
        showMessage(parts.shelfHost, 'Book gallery is temporarily unavailable.');
        console.error('Book gallery data fetch failed:', err);
      });
  }

  document.querySelectorAll('[data-list]').forEach(function (container) {
    // A second script tag on the same page re-runs this whole file and
    // re-matches every gallery div — this guard keeps an already-built
    // gallery from being built again.
    if (container.dataset.ntInitialized) return;
    container.dataset.ntInitialized = 'true';
    init(container);
  });
})();
