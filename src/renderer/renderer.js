(function () {
  'use strict';

  const {
    escapeHtml,
    getWeatherIcon,
    resolveWeatherEffect,
    resolveWeatherEffectMode,
    formatWindSummary,
    formatFeelsLike,
    formatUvIndex,
    extractCurrentUvIndex,
    buildHighUvAdvisory,
    mergeWeatherAlerts,
    isValidTimeZone,
    getZonedDateParts,
    getZonedDayBoundsMs,
    isNightModeNow,
    formatEventTime,
    parseCalendarEvents,
    getEventsForDay,
    getUpcomingTodayEvents,
    formatAlertExpiry,
    computeRadarTileGrid,
    resizeGooglePhotoUrl,
    formatPhotoMetadata,
    createPhotoDeck,
    selectNightGalleryBatch
  } = window.DashboardUtils;

  const FALLBACK_BG = '../../assets/placeholder-background.jpg';
  const WEATHER_TIMEOUT_MS = 10000;
  const DATA_REFRESH_INTERVAL_MS = 15 * 60 * 1000;
  const RADAR_REFRESH_INTERVAL_MS = 5 * 60 * 1000;
  const RADAR_RESIZE_DEBOUNCE_MS = 150;
  const FADE_CLEANUP_DELAY_MS = 1600;
  const BLUR_BACKDROP_PHOTO_SIZE = 256;
  const NIGHT_GALLERY_PHOTO_SIZE = 1600;
  const MAX_TODAY_EVENTS = 8;
  const MAX_WEATHER_ALERTS = 4;
  const NIGHT_GALLERY_LOOKAHEAD = 5;
  const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  function getAPI() {
    return window.electronAPI || null;
  }

  function getConfig() {
    const api = getAPI();
    return (api && api.config) || {};
  }

  function preloadImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.onload = () => {
        const result = {
          url,
          isLandscape: img.naturalWidth > img.naturalHeight
        };
        if (typeof img.decode === 'function') {
          img.decode().catch(() => {}).then(() => resolve(result));
        } else {
          resolve(result);
        }
      };
      img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
      img.src = url;
    });
  }

  // ---------------------------------------------------------------------------
  // Ambient Weather Effects (Rain, Snow, Fog)
  // ---------------------------------------------------------------------------

  let activeWeatherEffect = 'none';

  function wrapPiBands(innerHtml) {
    return (
      `<div class="weather-band weather-band-top">${innerHtml}</div>` +
      `<div class="weather-band weather-band-bottom">${innerHtml}</div>`
    );
  }

  function renderWeatherEffects(effect) {
    const normalized = effect || 'none';
    if (normalized === activeWeatherEffect) return;
    activeWeatherEffect = normalized;

    const container = document.getElementById('weather-effects');
    if (!container) return;

    const mode = resolveWeatherEffectMode(getConfig());
    const lightweight = mode === 'light';
    const piMode = mode === 'pi';
    container.dataset.effect = normalized;
    container.dataset.mode = mode;
    container.classList.toggle('is-lightweight', lightweight);
    container.classList.toggle('is-pi', piMode);

    if (normalized === 'rain') {
      const rainHtml =
        '<div class="rain-stage">' +
        '<div class="rain-layer rain-layer-near"></div>' +
        (lightweight ? '' : '<div class="rain-layer rain-layer-far"></div>') +
        '</div>';
      container.innerHTML = piMode ? wrapPiBands(rainHtml) : rainHtml;
    } else if (normalized === 'snow') {
      const snowHtml =
        '<div class="snow-layer snow-layer-near"></div>' +
        (lightweight ? '' : '<div class="snow-layer snow-layer-far"></div>');
      container.innerHTML = piMode ? wrapPiBands(snowHtml) : snowHtml;
    } else if (normalized === 'fog') {
      container.innerHTML =
        '<div class="fog-veil"></div>' +
        '<div class="fog-layer fog-layer-1"></div>' +
        '<div class="fog-layer fog-layer-2"></div>' +
        '<div class="fog-layer fog-layer-3"></div>';
    } else {
      container.innerHTML = '';
    }
  }

  // ---------------------------------------------------------------------------
  // Weather
  // ---------------------------------------------------------------------------

  let hasWeatherData = false;
  let activeTimeZone = null;
  let lastCalendarData = null;
  let lastParsedEvents = null;
  let lastNwsAlerts = [];
  let currentUvAdvisory = null;

  async function loadWeather() {
    const weatherPlaceholder = document.getElementById('weather-placeholder');
    const forecastContainer = document.getElementById('forecast-container-wrapper');

    if (!hasWeatherData) {
      weatherPlaceholder.innerHTML = '<div class="loading">Loading weather…</div>';
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), WEATHER_TIMEOUT_MS);

    try {
      const { lat, lon } = getConfig();
      if (lat == null || lat === '' || lon == null || lon === '') {
        throw new Error('Missing LATITUDE or LONGITUDE in .env');
      }

      const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&current=temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m,wind_direction_10m&hourly=uv_index&daily=weather_code,temperature_2m_min,temperature_2m_max&temperature_unit=fahrenheit&wind_speed_unit=mph&forecast_days=6&timezone=auto`;
      const response = await fetch(url, { signal: controller.signal });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const data = await response.json();
      if (
        !data.current ||
        !data.daily ||
        !Array.isArray(data.daily.time) ||
        data.daily.time.length === 0 ||
        !Array.isArray(data.daily.weather_code) ||
        !Array.isArray(data.daily.temperature_2m_max) ||
        !Array.isArray(data.daily.temperature_2m_min)
      ) {
        throw new Error('Unexpected weather response format');
      }

      const { current, daily } = data;
      const currentUv = extractCurrentUvIndex(data);
      currentUvAdvisory = buildHighUvAdvisory(currentUv, data);

      if (isValidTimeZone(data.timezone) && data.timezone !== activeTimeZone) {
        activeTimeZone = data.timezone;
        updateClock();
        updateNightMode();
        if (lastCalendarData) {
          renderCalendar(lastCalendarData);
        }
        loadCalendar();
      }
      renderCombinedWeatherAlerts();
      renderWeatherEffects(resolveWeatherEffect(current.weather_code, getConfig()));
      const icon = getWeatherIcon(current.weather_code, current.is_day !== 0);
      const tempF = Math.round(current.temperature_2m);
      const todayHigh = Math.round(daily.temperature_2m_max[0]);
      const todayLow = Math.round(daily.temperature_2m_min[0]);
      const windSummary = formatWindSummary(current.wind_speed_10m, current.wind_direction_10m);
      const feelsLikeLabel = formatFeelsLike(current.apparent_temperature);
      const uvLabel = formatUvIndex(currentUv);
      const isHighUv = Boolean(currentUvAdvisory);
      const detailParts = [];
      if (windSummary) {
        detailParts.push(`<span class="today-detail">${escapeHtml(windSummary)}</span>`);
      }
      if (uvLabel) {
        detailParts.push(
          `<span class="today-detail${isHighUv ? ' is-uv-high' : ''}">UV ${escapeHtml(uvLabel)}</span>`
        );
      }
      const feelsLikeHtml = feelsLikeLabel
        ? `<span class="today-feels">${escapeHtml(feelsLikeLabel)}</span>`
        : '';
      const detailsHtml = detailParts.length > 0
        ? `<div class="today-stat-row today-details">${detailParts.join('')}</div>`
        : '';

      weatherPlaceholder.innerHTML = `
        <div class="today-weather">
          <div class="today-main">
            <div class="today-icon">${icon}</div>
            <div class="today-temp">${tempF}°</div>
          </div>
          <div class="today-stats">
            <div class="today-stat-row today-stat-row-primary">
              <span class="today-range">H ${todayHigh}° / L ${todayLow}°</span>
              ${feelsLikeHtml}
            </div>
            ${detailsHtml}
          </div>
        </div>`;

      const forecastDays = daily.time.slice(1, 6).map((dateStr, offset) => {
        const idx = offset + 1;
        const [year, month, day] = dateStr.split('-').map(Number);
        const utcDate = new Date(Date.UTC(year, month - 1, day, 12));
        return {
          name: utcDate.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
          icon: getWeatherIcon(daily.weather_code[idx]),
          high: Math.round(daily.temperature_2m_max[idx]),
          low: Math.round(daily.temperature_2m_min[idx])
        };
      });

      forecastContainer.innerHTML = forecastDays.map(day => `
        <div class="forecast-day">
          <div class="day-name">${escapeHtml(day.name)}</div>
          <div class="forecast-icon">${day.icon}</div>
          <div class="day-temp">${day.high}° / <span class="low">${day.low}°</span></div>
        </div>`).join('');

      hasWeatherData = true;
    } catch (error) {
      console.error('Weather load error:', error);
      // Keep showing last good weather if a background refresh fails
      if (!hasWeatherData) {
        const message = error.message && error.message.startsWith('Missing ')
          ? error.message
          : 'Unable to load weather. Please check your internet connection.';
        weatherPlaceholder.innerHTML = `<div class="error">⚠️ ${escapeHtml(message)}</div>`;
      }
    } finally {
      clearTimeout(timeoutId);
    }
  }

  function renderWeatherAlerts(alerts) {
    const container = document.getElementById('weather-alerts-section');
    if (!container) return;

    if (!Array.isArray(alerts) || alerts.length === 0) {
      container.innerHTML = '';
      return;
    }

    const tz = activeTimeZone || undefined;
    const visibleAlerts = alerts.slice(0, MAX_WEATHER_ALERTS);
    const overflowCount = alerts.length - visibleAlerts.length;

    const itemsHtml = visibleAlerts.map(alert => {
      const severityClass = `severity-${escapeHtml(String(alert.severity || 'unknown').toLowerCase())}`;
      const metaText = alert.metaText || formatAlertExpiry(alert.expires, tz);
      return `
        <div class="weather-alert-item ${severityClass}" title="${escapeHtml(alert.headline || alert.event)}">
          <div class="weather-alert-event">${escapeHtml(alert.event)}</div>
          ${metaText ? `<div class="weather-alert-meta">${escapeHtml(metaText)}</div>` : ''}
        </div>`;
    }).join('');

    const moreHtml = overflowCount > 0
      ? `<div class="weather-alerts-more">+${overflowCount} more</div>`
      : '';

    container.innerHTML = `${itemsHtml}${moreHtml}`;
  }

  function renderCombinedWeatherAlerts() {
    renderWeatherAlerts(mergeWeatherAlerts(lastNwsAlerts, currentUvAdvisory));
  }

  const RADAR_TILE_SIZE = 256;
  const RADAR_ZOOM = 8;

  let isRadarActive = false;
  let radarResizeTimer = null;

  function renderRadarTiles(lat, lon) {
    const container = document.getElementById('radar-map');
    if (!container) return;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || Math.round(window.innerHeight * 0.66);
    const tiles = computeRadarTileGrid(lat, lon, width, height, RADAR_ZOOM, RADAR_TILE_SIZE);
    const cacheBust = Math.floor(Date.now() / RADAR_REFRESH_INTERVAL_MS);
    const baseTiles = [];
    const overlayTiles = [];

    for (const tile of tiles) {
      const baseUrl = `https://tile.openstreetmap.org/${RADAR_ZOOM}/${tile.x}/${tile.y}.png`;
      const radarUrl = `https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/${RADAR_ZOOM}/${tile.x}/${tile.y}.png?t=${cacheBust}`;

      baseTiles.push(`<img class="radar-tile" src="${baseUrl}" alt="" style="left:${tile.left}px;top:${tile.top}px;" referrerpolicy="no-referrer">`);
      overlayTiles.push(`<img class="radar-tile" src="${radarUrl}" alt="" style="left:${tile.left}px;top:${tile.top}px;" referrerpolicy="no-referrer">`);
    }

    container.innerHTML = `
      <div class="radar-tile-layer is-base">${baseTiles.join('')}</div>
      <div class="radar-tile-layer is-overlay">${overlayTiles.join('')}</div>
      <div class="radar-center-pin"></div>`;
  }

  function updateRadarBackground(isSevere) {
    const container = document.getElementById('radar-map');
    if (!container) return;

    const cfg = getConfig();
    const numLat = Number(cfg.lat);
    const numLon = Number(cfg.lon);
    const hasValidCoords =
      cfg.lat !== '' && cfg.lat != null && cfg.lon !== '' && cfg.lon != null &&
      Number.isFinite(numLat) && Number.isFinite(numLon);

    const active = Boolean((isSevere || cfg.forceRadar) && hasValidCoords);
    isRadarActive = active;
    document.body.classList.toggle('has-severe-radar', active);

    if (active) {
      renderRadarTiles(numLat, numLon);
    } else if (container.innerHTML !== '') {
      container.innerHTML = '';
    }
  }

  async function loadWeatherAlerts() {
    try {
      const api = getAPI();
      if (!api || !api.getWeatherAlerts) return;
      const result = await api.getWeatherAlerts();
      if (result && result.ok) {
        lastNwsAlerts = Array.isArray(result.alerts) ? result.alerts : [];
        renderCombinedWeatherAlerts();
        updateRadarBackground(Boolean(result.hasSevereAlert));
      }
    } catch (error) {
      console.error('Weather alerts load error:', error);
    }
  }

  // ---------------------------------------------------------------------------
  // Calendar
  // ---------------------------------------------------------------------------

  function renderTodayEvents(parsedEvents, todayParts, tz, nowMs = Date.now()) {
    const container = document.getElementById('today-events-section');
    if (!container) return;

    const todayEvents = getUpcomingTodayEvents(parsedEvents, todayParts, tz, nowMs);

    if (todayEvents.length === 0) {
      container.innerHTML = '<div class="today-events-empty">No upcoming events today</div>';
      return;
    }

    const visibleEvents = todayEvents.slice(0, MAX_TODAY_EVENTS);
    const overflowCount = todayEvents.length - visibleEvents.length;

    const itemsHtml = visibleEvents.map(ev => {
      const timeLabel = ev.isAllDay ? 'All day' : formatEventTime(ev.startDate, tz);
      return `
        <div class="today-event-item" style="border-left-color:${escapeHtml(ev.color)};">
          <span class="today-event-time">${escapeHtml(timeLabel)}</span>
          <span class="today-event-summary">${escapeHtml(ev.summary)}</span>
        </div>`;
    }).join('');

    const moreHtml = overflowCount > 0
      ? `<div class="today-events-more">+${overflowCount} more</div>`
      : '';

    container.innerHTML = `${itemsHtml}${moreHtml}`;
  }

  function fitCalendarDayEvents() {
    const containers = document.querySelectorAll('.calendar-events');
    for (const container of containers) {
      const eventEls = Array.from(container.querySelectorAll('.calendar-event'));
      const moreEl = container.querySelector('.calendar-more');
      if (!moreEl || eventEls.length === 0) continue;

      // Reset to show all events and hide the overflow indicator
      for (const el of eventEls) {
        el.classList.remove('is-hidden');
      }
      moreEl.classList.add('is-hidden');

      if (container.clientHeight <= 0 || container.scrollHeight <= container.clientHeight + 1) {
        continue;
      }

      // Hide trailing events until the visible events + "+N more" indicator fit cleanly
      moreEl.classList.remove('is-hidden');
      let hiddenCount = 0;
      for (let i = eventEls.length - 1; i >= 0; i--) {
        eventEls[i].classList.add('is-hidden');
        hiddenCount++;
        const visibleCount = eventEls.length - hiddenCount;
        moreEl.textContent = visibleCount > 0
          ? `+${hiddenCount} more`
          : `${hiddenCount} event${hiddenCount === 1 ? '' : 's'}`;
        if (container.scrollHeight <= container.clientHeight + 1) {
          break;
        }
      }
    }
  }

  function renderCalendar(data) {
    lastCalendarData = data;
    const calendarSection = document.getElementById('calendar-section');
    const rangeStart = new Date(data.rangeStart);
    const rangeEnd = new Date(data.rangeEnd);
    const now = new Date();
    const tz = activeTimeZone || undefined;

    const todayParts = getZonedDateParts(now, tz);
    const todayKey = todayParts.year * 10000 + todayParts.month * 100 + todayParts.day;
    const startParts = getZonedDateParts(rangeStart, tz);
    const endParts = getZonedDateParts(rangeEnd, tz);

    const formatZonedDate = (y, m, d, opts) =>
      new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' });

    const titleStart = formatZonedDate(startParts.year, startParts.month, startParts.day, { month: 'short', day: 'numeric' });
    const titleEnd = formatZonedDate(endParts.year, endParts.month, endParts.day, { month: 'short', day: 'numeric' });

    const legendHtml = (data.sources || []).map(src => `
      <span class="legend-item" title="${src.ok ? 'Loaded' : 'Failed to load'}">
        <span class="legend-dot" style="background:${escapeHtml(src.color)};"></span>
        <span>${escapeHtml(src.name)}${src.ok ? '' : ' ⚠️'}</span>
      </span>`).join('');

    const weekdayHtml = WEEKDAYS.map(d => `<div class="weekday-label">${d}</div>`).join('');
    const parsedEvents = parseCalendarEvents(data.events);
    lastParsedEvents = parsedEvents;
    renderTodayEvents(parsedEvents, todayParts, tz, now.getTime());

    const daysHtml = [];
    for (let i = 0; i < 14; i++) {
      const iterDate = new Date(Date.UTC(startParts.year, startParts.month - 1, startParts.day + i));
      const y = iterDate.getUTCFullYear();
      const m = iterDate.getUTCMonth() + 1;
      const d = iterDate.getUTCDate();
      const dayKey = y * 10000 + m * 100 + d;

      const { startMs: dayStartMs, endMs: dayEndMs } = getZonedDayBoundsMs(y, m, d, tz);
      const isToday = dayKey === todayKey;
      const isPast = dayKey < todayKey;

      const dayLabel = (i === 0 || d === 1)
        ? formatZonedDate(y, m, d, { month: 'short', day: 'numeric' })
        : String(d);

      const dayEvents = getEventsForDay(parsedEvents, dayStartMs, dayEndMs, dayKey);
      const eventsHtml = dayEvents.map(ev => {
        const timePart = ev.isAllDay
          ? ''
          : `<span class="calendar-event-time">${formatEventTime(ev.startDate, tz)}</span>`;
        return `<div class="calendar-event${ev.isAllDay ? ' is-all-day' : ''}" style="border-left-color:${escapeHtml(ev.color)};">${timePart}${escapeHtml(ev.summary)}</div>`;
      }).join('');

      const moreHtml = dayEvents.length > 0
        ? '<div class="calendar-more is-hidden"></div>'
        : '';

      daysHtml.push(`
        <div class="calendar-day${isToday ? ' is-today' : ''}${isPast ? ' is-past' : ''}">
          <div class="calendar-day-number">${dayLabel}</div>
          <div class="calendar-events">${eventsHtml}${moreHtml}</div>
        </div>`);
    }

    calendarSection.innerHTML = `
      <div class="calendar-header">
        <div class="calendar-title">${titleStart} – ${titleEnd}</div>
        <div class="calendar-legend">${legendHtml}</div>
      </div>
      <div class="calendar-weekdays">${weekdayHtml}</div>
      <div class="calendar-grid">${daysHtml.join('')}</div>`;
    fitCalendarDayEvents();
  }

  let hasCalendarData = false;

  async function loadCalendar() {
    const calendarSection = document.getElementById('calendar-section');
    if (!hasCalendarData) {
      calendarSection.innerHTML = '<div class="calendar-empty">Loading calendar…</div>';
    }

    try {
      const api = getAPI();
      if (!api || !api.getCalendarEvents) {
        throw new Error('Calendar API unavailable');
      }
      const data = await api.getCalendarEvents(activeTimeZone || undefined);
      renderCalendar(data);
      hasCalendarData = true;
    } catch (error) {
      console.error('Calendar load error:', error);
      if (!hasCalendarData) {
        calendarSection.innerHTML = '<div class="calendar-empty">Unable to load calendar events.</div>';
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Clock
  // ---------------------------------------------------------------------------

  let lastClockText = '';
  let lastDateText = '';
  let lastClockTimeZone = null;
  let cachedDateFormatter = null;
  let cachedDateFormatterTz = undefined;

  function formatFullDate(now, tz) {
    const key = tz || '';
    if (!cachedDateFormatter || cachedDateFormatterTz !== key) {
      const dateOptions = {
        weekday: 'long',
        month: 'long',
        year: 'numeric'
      };
      if (tz) dateOptions.timeZone = tz;
      cachedDateFormatter = new Intl.DateTimeFormat('en-US', dateOptions);
      cachedDateFormatterTz = key;
    }
    return cachedDateFormatter.format(now);
  }

  function updateClock() {
    const now = new Date();
    const tz = activeTimeZone || undefined;
    const clockText = formatEventTime(now, tz);
    const tzChanged = (tz || '') !== lastClockTimeZone;

    if (clockText === lastClockText && !tzChanged) {
      return;
    }

    lastClockTimeZone = tz || '';
    if (clockText !== lastClockText) {
      document.getElementById('clock').textContent = clockText;
      lastClockText = clockText;
      if (lastParsedEvents) {
        renderTodayEvents(lastParsedEvents, getZonedDateParts(now, tz), tz, now.getTime());
      }
    }

    const dateText = formatFullDate(now, tz);
    if (dateText !== lastDateText) {
      const hadPreviousDate = lastDateText !== '';
      document.getElementById('full-date').textContent = dateText;
      lastDateText = dateText;
      if (hadPreviousDate) {
        loadCalendar();
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Background Slideshow
  // ---------------------------------------------------------------------------

  const mainDeck = createPhotoDeck({
    label: 'Google Photos album',
    fetchAlbum: async () => {
      const api = getAPI();
      return api && api.getPhotosAlbum ? api.getPhotosAlbum() : null;
    }
  });

  let activeSlideSlot = 'a';
  let slideshowTimer = null;
  let slideCleanupTimer = null;
  let isStartingSlideshow = false;
  let isAdvancingSlideshow = false;
  let slideRequestId = 0;

  function applyPhotoMetadata(meta) {
    const el = document.getElementById('photo-metadata');
    if (!el) return;
    el.textContent = formatPhotoMetadata(meta);
  }

  function applyHeaderBackdrop(brightness) {
    const clockSection = document.getElementById('clock-section');
    const weatherSection = document.getElementById('today-weather-section');
    if (clockSection) {
      clockSection.classList.toggle('is-bright-bg', Boolean(brightness && brightness.clockBright));
    }
    if (weatherSection) {
      weatherSection.classList.toggle('is-bright-bg', Boolean(brightness && brightness.weatherBright));
    }
  }

  function fetchPhotoDetails(url) {
    const api = getAPI();
    if (!api || !api.getPhotoDetails) {
      return Promise.resolve(null);
    }
    return api.getPhotoDetails(url).catch(() => null);
  }

  function fetchHeaderBrightness(url) {
    const api = getAPI();
    if (!api || !api.getPhotoHeaderBrightness) {
      return Promise.resolve(null);
    }
    const aspect = window.innerHeight > 0 ? window.innerWidth / window.innerHeight : 9 / 16;
    return api.getPhotoHeaderBrightness(url, aspect).catch(() => null);
  }

  async function showSlide(url) {
    const requestId = ++slideRequestId;
    try {
      const [{ isLandscape }, brightness, fetchedDetails] = await Promise.all([
        preloadImage(url),
        fetchHeaderBrightness(url),
        fetchPhotoDetails(url)
      ]);
      if (requestId !== slideRequestId) return;

      const nextSlot = activeSlideSlot === 'a' ? 'b' : 'a';
      const nextEl = document.getElementById(`bg-slide-${nextSlot}`);
      const prevEl = document.getElementById(`bg-slide-${activeSlideSlot}`);
      const bgUrl = `url(${JSON.stringify(url)})`;
      const blurUrl = isLandscape
        ? `url(${JSON.stringify(resizeGooglePhotoUrl(url, BLUR_BACKDROP_PHOTO_SIZE))})`
        : '';

      if (slideCleanupTimer) {
        clearTimeout(slideCleanupTimer);
        slideCleanupTimer = null;
      }

      nextEl.classList.toggle('is-landscape', isLandscape);
      nextEl.querySelector('.bg-slide-blur').style.backgroundImage = blurUrl;
      nextEl.querySelector('.bg-slide-main').style.backgroundImage = bgUrl;
      nextEl.classList.add('is-active');
      prevEl.classList.remove('is-active');
      activeSlideSlot = nextSlot;
      applyHeaderBackdrop(brightness);
      const baseMeta = mainDeck.getMetadata(url);
      applyPhotoMetadata(fetchedDetails ? { ...(baseMeta || {}), ...fetchedDetails } : baseMeta);

      const clearPrevSlide = () => {
        if (!prevEl.classList.contains('is-active')) {
          prevEl.querySelector('.bg-slide-blur').style.backgroundImage = '';
          prevEl.querySelector('.bg-slide-main').style.backgroundImage = '';
          prevEl.classList.remove('is-landscape');
        }
      };
      if (getConfig().fadeTransitions) {
        slideCleanupTimer = setTimeout(() => {
          slideCleanupTimer = null;
          clearPrevSlide();
        }, FADE_CLEANUP_DELAY_MS);
      } else {
        clearPrevSlide();
      }

      console.log(`Main slide (${isLandscape ? 'landscape' : 'portrait'})`);
    } catch (err) {
      console.warn(err.message);
    }
  }

  async function advanceSlideshow() {
    if (isAdvancingSlideshow || mainDeck.length === 0) return;
    isAdvancingSlideshow = true;
    try {
      await mainDeck.prepareNextTurn();
      if (mainDeck.length === 0) return;
      const url = mainDeck.photos[mainDeck.pullIndex()];
      await showSlide(url);
    } finally {
      isAdvancingSlideshow = false;
    }
  }

  async function loadPhotosSlideshow() {
    if (isStartingSlideshow) return;
    isStartingSlideshow = true;
    try {
      const loaded = await mainDeck.refresh();
      if (!loaded && mainDeck.length === 0) {
        await showSlide(FALLBACK_BG);
        return;
      }

      if (!slideshowTimer && mainDeck.length > 0) {
        await advanceSlideshow();
        if (!slideshowTimer) {
          const intervalSeconds = getConfig().photoIntervalSeconds || 30;
          slideshowTimer = setInterval(advanceSlideshow, Math.max(1, intervalSeconds) * 1000);
        }
      }
    } finally {
      isStartingSlideshow = false;
    }
  }

  // ---------------------------------------------------------------------------
  // Night Mode & Art Gallery
  // ---------------------------------------------------------------------------

  const nightDeck = createPhotoDeck({
    label: 'Night Gallery album',
    fetchAlbum: async () => {
      const api = getAPI();
      return api && api.getNightGallery ? api.getNightGallery() : null;
    },
    onEmpty: () => {
      document.body.classList.remove('has-night-gallery');
    }
  });

  let activeGallerySlot = 'a';
  let nightGalleryTimer = null;
  let galleryCleanupTimer = null;
  let lastNightModeState = null;
  let isStartingNightGallery = false;
  let isAdvancingNightGallery = false;

  async function advanceNightGallery() {
    if (isAdvancingNightGallery || !lastNightModeState || nightDeck.length === 0) return;
    isAdvancingNightGallery = true;

    try {
      await nightDeck.prepareNextTurn();
      const preloadGalleryImage = (url) =>
        preloadImage(resizeGooglePhotoUrl(url, NIGHT_GALLERY_PHOTO_SIZE));
      const displayPhotos = await selectNightGalleryBatch(nightDeck, preloadGalleryImage, {
        maxLookahead: NIGHT_GALLERY_LOOKAHEAD,
        shouldContinue: () => Boolean(lastNightModeState)
      });
      if (!displayPhotos || displayPhotos.length === 0) return;

      console.log(`Night gallery (${displayPhotos.map(p => p.isLandscape ? 'landscape' : 'portrait').join(' + ')})`);

      const nextSlot = activeGallerySlot === 'a' ? 'b' : 'a';
      const nextEl = document.getElementById(`night-gallery-slide-${nextSlot}`);
      const prevEl = document.getElementById(`night-gallery-slide-${activeGallerySlot}`);

      if (galleryCleanupTimer) {
        clearTimeout(galleryCleanupTimer);
        galleryCleanupTimer = null;
      }

      nextEl.innerHTML = displayPhotos.map(p => `
        <div class="night-gallery-item">
          <img src="${escapeHtml(p.url)}" referrerpolicy="no-referrer" alt="">
        </div>`).join('');
      nextEl.classList.add('is-active');
      prevEl.classList.remove('is-active');
      activeGallerySlot = nextSlot;

      const clearPrevGallery = () => {
        if (!prevEl.classList.contains('is-active')) {
          prevEl.innerHTML = '';
        }
      };
      if (getConfig().fadeTransitions) {
        galleryCleanupTimer = setTimeout(() => {
          galleryCleanupTimer = null;
          clearPrevGallery();
        }, FADE_CLEANUP_DELAY_MS);
      } else {
        clearPrevGallery();
      }
    } catch (err) {
      console.warn(err.message);
    } finally {
      isAdvancingNightGallery = false;
    }
  }

  async function startNightGallery() {
    if (isStartingNightGallery) return;
    isStartingNightGallery = true;
    try {
      if (nightDeck.length === 0) {
        await nightDeck.refresh();
      }
      if (!lastNightModeState || nightDeck.length === 0) return;

      document.body.classList.add('has-night-gallery');
      await advanceNightGallery();

      if (lastNightModeState && !nightGalleryTimer) {
        const intervalSeconds = getConfig().nightGalleryIntervalSeconds || 60;
        nightGalleryTimer = setInterval(advanceNightGallery, Math.max(1, intervalSeconds) * 1000);
      }
    } finally {
      isStartingNightGallery = false;
    }
  }

  function stopNightGallery() {
    if (nightGalleryTimer) {
      clearInterval(nightGalleryTimer);
      nightGalleryTimer = null;
    }
  }

  function updateNightMode() {
    const active = isNightModeNow(getConfig(), new Date(), activeTimeZone || undefined);
    if (active === lastNightModeState) return;
    lastNightModeState = active;
    document.body.classList.toggle('is-night-mode', active);
    if (active) {
      startNightGallery();
    } else {
      stopNightGallery();
    }
  }

  // ---------------------------------------------------------------------------
  // Bootstrap
  // ---------------------------------------------------------------------------

  window.addEventListener('load', () => {
    try {
      if (getConfig().fadeTransitions) {
        document.body.classList.add('fade-transitions');
      }

      renderWeatherEffects(resolveWeatherEffect(null, getConfig()));
      updateRadarBackground(false);
      fetchHeaderBrightness(FALLBACK_BG).then((brightness) => {
        if (slideRequestId === 0) applyHeaderBackdrop(brightness);
      });
      loadWeather();
      loadWeatherAlerts();
      loadCalendar();
      loadPhotosSlideshow();
      updateNightMode();

      window.addEventListener('online', () => {
        loadWeather();
        loadWeatherAlerts();
        loadCalendar();
        if (mainDeck.length === 0) {
          loadPhotosSlideshow();
        }
        if (lastNightModeState && nightDeck.length === 0) {
          startNightGallery();
        }
      });

      window.addEventListener('resize', () => {
        clearTimeout(radarResizeTimer);
        radarResizeTimer = setTimeout(() => {
          fitCalendarDayEvents();
          if (isRadarActive) {
            const cfg = getConfig();
            renderRadarTiles(Number(cfg.lat), Number(cfg.lon));
          }
        }, RADAR_RESIZE_DEBOUNCE_MS);
      });

      setInterval(() => {
        if (isRadarActive) {
          const cfg = getConfig();
          renderRadarTiles(Number(cfg.lat), Number(cfg.lon));
        }
      }, RADAR_REFRESH_INTERVAL_MS);

      setInterval(() => {
        loadWeather();
        loadWeatherAlerts();
        loadCalendar();
      }, DATA_REFRESH_INTERVAL_MS);

      updateClock();
      setInterval(() => {
        updateClock();
        updateNightMode();
      }, 1000);
    } catch (error) {
      console.error('Fatal error:', error);
      document.getElementById('weather-placeholder').innerHTML = '<div class="error">⚠️ App error</div>';
    }
  });
})();
