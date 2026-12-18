(function () {
  'use strict';

  const {
    escapeHtml,
    getWeatherIcon,
    isNightModeNow,
    formatEventTime,
    parseCalendarEvents,
    getEventsForDay,
    createPhotoDeck,
    selectNightGalleryBatch
  } = window.DashboardUtils;

  const FALLBACK_BG = 'placeholder-background.jpg';
  const WEATHER_TIMEOUT_MS = 10000;
  const DATA_REFRESH_INTERVAL_MS = 15 * 60 * 1000;
  const MAX_EVENTS_PER_DAY = 4;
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
      img.onload = () => resolve({
        url,
        isLandscape: img.naturalWidth > img.naturalHeight
      });
      img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
      img.src = url;
    });
  }

  // ---------------------------------------------------------------------------
  // Weather
  // ---------------------------------------------------------------------------

  let hasWeatherData = false;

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

      const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&current=temperature_2m,weather_code,is_day&daily=weather_code,temperature_2m_min,temperature_2m_max&temperature_unit=fahrenheit&forecast_days=6&timezone=auto`;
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
      const icon = getWeatherIcon(current.weather_code, current.is_day !== 0);
      const tempF = Math.round(current.temperature_2m);
      const todayHigh = Math.round(daily.temperature_2m_max[0]);
      const todayLow = Math.round(daily.temperature_2m_min[0]);

      weatherPlaceholder.innerHTML = `
        <div class="today-weather">
          <div class="today-main">
            <div class="today-temp">${tempF}°</div>
            <div class="today-icon">${icon}</div>
          </div>
          <div class="today-range">H ${todayHigh}° / L ${todayLow}°</div>
        </div>`;

      const forecastDays = daily.time.slice(1, 6).map((dateStr, offset) => {
        const idx = offset + 1;
        const [year, month, day] = dateStr.split('-').map(Number);
        const localDate = new Date(year, month - 1, day);
        return {
          name: localDate.toLocaleDateString('en-US', { weekday: 'short' }),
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

  // ---------------------------------------------------------------------------
  // Calendar
  // ---------------------------------------------------------------------------

  function renderCalendar(data) {
    const calendarSection = document.getElementById('calendar-section');
    const rangeStart = new Date(data.rangeStart);
    const rangeEnd = new Date(data.rangeEnd);
    const now = new Date();
    const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime();

    const titleStart = rangeStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const titleEnd = rangeEnd.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

    const legendHtml = (data.sources || []).map(src => `
      <span class="legend-item" title="${src.ok ? 'Loaded' : 'Failed to load'}">
        <span class="legend-dot" style="background:${escapeHtml(src.color)};"></span>
        <span>${escapeHtml(src.name)}${src.ok ? '' : ' ⚠️'}</span>
      </span>`).join('');

    const weekdayHtml = WEEKDAYS.map(d => `<div class="weekday-label">${d}</div>`).join('');
    const parsedEvents = parseCalendarEvents(data.events);

    const daysHtml = [];
    for (let i = 0; i < 14; i++) {
      const dayStart = new Date(rangeStart.getFullYear(), rangeStart.getMonth(), rangeStart.getDate() + i, 0, 0, 0, 0);
      const dayStartMs = dayStart.getTime();
      const dayEndMs = new Date(rangeStart.getFullYear(), rangeStart.getMonth(), rangeStart.getDate() + i, 23, 59, 59, 999).getTime();
      const isToday = dayStartMs === todayMs;
      const isPast = dayStartMs < todayMs;

      const dayLabel = (i === 0 || dayStart.getDate() === 1)
        ? dayStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
        : String(dayStart.getDate());

      const dayEvents = getEventsForDay(parsedEvents, dayStartMs, dayEndMs);
      const visibleEvents = dayEvents.slice(0, MAX_EVENTS_PER_DAY);
      const overflowCount = dayEvents.length - visibleEvents.length;

      const eventsHtml = visibleEvents.map(ev => {
        const timePart = ev.isAllDay
          ? ''
          : `<span class="calendar-event-time">${formatEventTime(ev.startDate)}</span>`;
        return `<div class="calendar-event${ev.isAllDay ? ' is-all-day' : ''}" style="border-left-color:${escapeHtml(ev.color)};">${timePart}${escapeHtml(ev.summary)}</div>`;
      }).join('');

      const moreHtml = overflowCount > 0
        ? `<div class="calendar-more">+${overflowCount} more</div>`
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
      const data = await api.getCalendarEvents();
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

  function updateClock() {
    const now = new Date();
    const clockText = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const dateText = now.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      year: 'numeric'
    });

    if (clockText !== lastClockText) {
      document.getElementById('clock').textContent = clockText;
      lastClockText = clockText;
    }
    if (dateText !== lastDateText) {
      document.getElementById('full-date').textContent = dateText;
      lastDateText = dateText;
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
  let isStartingSlideshow = false;
  let isAdvancingSlideshow = false;

  async function showSlide(url) {
    try {
      const { isLandscape } = await preloadImage(url);
      const nextSlot = activeSlideSlot === 'a' ? 'b' : 'a';
      const nextEl = document.getElementById(`bg-slide-${nextSlot}`);
      const prevEl = document.getElementById(`bg-slide-${activeSlideSlot}`);
      const bgUrl = `url(${JSON.stringify(url)})`;

      nextEl.classList.toggle('is-landscape', isLandscape);
      nextEl.querySelector('.bg-slide-blur').style.backgroundImage = isLandscape ? bgUrl : '';
      nextEl.querySelector('.bg-slide-main').style.backgroundImage = bgUrl;
      nextEl.classList.add('is-active');
      prevEl.classList.remove('is-active');
      activeSlideSlot = nextSlot;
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
  let lastNightModeState = null;
  let isStartingNightGallery = false;
  let isAdvancingNightGallery = false;

  async function advanceNightGallery() {
    if (isAdvancingNightGallery || !lastNightModeState || nightDeck.length === 0) return;
    isAdvancingNightGallery = true;

    try {
      await nightDeck.prepareNextTurn();
      const displayPhotos = await selectNightGalleryBatch(nightDeck, preloadImage, {
        maxLookahead: NIGHT_GALLERY_LOOKAHEAD,
        shouldContinue: () => Boolean(lastNightModeState)
      });
      if (!displayPhotos || displayPhotos.length === 0) return;

      console.log(`Night gallery (${displayPhotos.map(p => p.isLandscape ? 'landscape' : 'portrait').join(' + ')})`);

      const nextSlot = activeGallerySlot === 'a' ? 'b' : 'a';
      const nextEl = document.getElementById(`night-gallery-slide-${nextSlot}`);
      const prevEl = document.getElementById(`night-gallery-slide-${activeGallerySlot}`);

      nextEl.innerHTML = displayPhotos.map(p => `
        <div class="night-gallery-item">
          <img src="${escapeHtml(p.url)}" referrerpolicy="no-referrer" alt="">
        </div>`).join('');
      nextEl.classList.add('is-active');
      prevEl.classList.remove('is-active');
      activeGallerySlot = nextSlot;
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
    const active = isNightModeNow(getConfig());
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

      loadWeather();
      loadCalendar();
      loadPhotosSlideshow();
      updateNightMode();

      window.addEventListener('online', () => {
        loadWeather();
        loadCalendar();
        if (mainDeck.length === 0) {
          loadPhotosSlideshow();
        }
        if (lastNightModeState && nightDeck.length === 0) {
          startNightGallery();
        }
      });

      setInterval(() => {
        loadWeather();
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
