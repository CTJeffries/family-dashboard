(function () {
  'use strict';

  const FALLBACK_BG = 'placeholder-background.jpg';
  const WEATHER_TIMEOUT_MS = 10000;
  const DATA_REFRESH_INTERVAL_MS = 15 * 60 * 1000;
  const MAX_EVENTS_PER_DAY = 4;
  const NIGHT_GALLERY_LOOKAHEAD = 5;
  const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  const WMO_ICONS = {
    0: '☀️', 1: '🌤️', 2: '⛅', 3: '☁️',
    45: '🌫️', 48: '🌫️',
    51: '🌦️', 53: '🌦️', 55: '🌧️', 56: '🌨️', 57: '🌨️',
    61: '🌧️', 63: '🌧️', 65: '🌧️', 66: '🌨️', 67: '🌨️',
    71: '❄️', 73: '❄️', 75: '❄️', 77: '❄️',
    80: '🌦️', 81: '🌧️', 82: '🌧️', 85: '🌨️', 86: '🌨️',
    95: '⛈️', 96: '⛈️', 99: '⛈️'
  };

  function getAPI() {
    return window.electronAPI || null;
  }

  function getConfig() {
    const api = getAPI();
    return (api && api.config) || {};
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function shuffleArray(items) {
    const copy = items.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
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

  function parseTimeToMinutes(timeStr) {
    if (!timeStr) return null;
    const normalized = String(timeStr).trim().replace('::', ':');
    const match = normalized.match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return null;
    const hours = Number(match[1]);
    const mins = Number(match[2]);
    if (hours < 0 || hours > 23 || mins < 0 || mins > 59) return null;
    return hours * 60 + mins;
  }

  function isNightModeNow(now = new Date()) {
    const config = getConfig();
    if (config.forceNightMode) return true;
    const startMins = parseTimeToMinutes(config.nightModeStart);
    const endMins = parseTimeToMinutes(config.nightModeEnd);
    if (startMins === null || endMins === null || startMins === endMins) {
      return false;
    }
    const nowMins = now.getHours() * 60 + now.getMinutes();
    if (startMins > endMins) {
      return nowMins >= startMins || nowMins < endMins;
    }
    return nowMins >= startMins && nowMins < endMins;
  }

  // ---------------------------------------------------------------------------
  // Weather
  // ---------------------------------------------------------------------------

  function getWeatherIcon(wmoCode, isDay = true) {
    if (!isDay && (wmoCode === 0 || wmoCode === 1)) {
      return '🌙';
    }
    return WMO_ICONS[wmoCode] || '☁️';
  }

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
      if (!data.current || !data.daily || !Array.isArray(data.daily.time)) {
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

  function formatEventTime(date) {
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  }

  function parseCalendarEvents(events) {
    return (events || []).map(ev => {
      const startDate = new Date(ev.start);
      let endMs = new Date(ev.end).getTime();
      const startMs = startDate.getTime();
      // iCal all-day DTEND is exclusive (midnight of the day after)
      if (ev.isAllDay && endMs > startMs) {
        endMs -= 1;
      }
      return { ...ev, startDate, startMs, endMs };
    });
  }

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

      const dayEvents = parsedEvents.filter(ev => ev.startMs <= dayEndMs && ev.endMs >= dayStartMs);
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
  // Shared Photo Deck Helper (shuffled cycling + refresh on cycle completion)
  // ---------------------------------------------------------------------------

  function createPhotoDeck(label, fetchAlbum, onEmpty) {
    let photos = [];
    let index = 0;
    let cycleCompleted = false;
    let isRefreshing = false;

    async function refresh() {
      if (isRefreshing) return false;
      isRefreshing = true;
      try {
        const result = await fetchAlbum();
        if (!result || !result.configured || !Array.isArray(result.photos) || result.photos.length === 0) {
          if (onEmpty) onEmpty();
          return false;
        }
        photos = shuffleArray(result.photos);
        index = 0;
        cycleCompleted = false;
        console.log(`Loaded ${label}: ${photos.length} photos`);
        return true;
      } catch (error) {
        console.error(`${label} load error:`, error);
        return false;
      } finally {
        isRefreshing = false;
      }
    }

    async function prepareNextTurn() {
      if (!cycleCompleted) return;
      cycleCompleted = false;
      const refreshed = await refresh();
      if (!refreshed && photos.length > 1) {
        photos = shuffleArray(photos);
      }
    }

    function pullIndex() {
      const current = index;
      index += 1;
      if (index >= photos.length) {
        index = 0;
        cycleCompleted = true;
      }
      return current;
    }

    return {
      get photos() { return photos; },
      get index() { return index; },
      get length() { return photos.length; },
      refresh,
      prepareNextTurn,
      pullIndex
    };
  }

  // ---------------------------------------------------------------------------
  // Background Slideshow
  // ---------------------------------------------------------------------------

  const mainDeck = createPhotoDeck('Google Photos album', async () => {
    const api = getAPI();
    return api && api.getPhotosAlbum ? api.getPhotosAlbum() : null;
  });

  let activeSlideSlot = 'a';
  let slideshowTimer = null;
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
    const loaded = await mainDeck.refresh();
    if (!loaded && mainDeck.length === 0) {
      await showSlide(FALLBACK_BG);
      return;
    }

    if (!slideshowTimer && mainDeck.length > 0) {
      await advanceSlideshow();
      const intervalSeconds = getConfig().photoIntervalSeconds || 30;
      slideshowTimer = setInterval(advanceSlideshow, Math.max(1, intervalSeconds) * 1000);
    }
  }

  // ---------------------------------------------------------------------------
  // Night Mode & Art Gallery
  // ---------------------------------------------------------------------------

  const nightDeck = createPhotoDeck(
    'Night Gallery album',
    async () => {
      const api = getAPI();
      return api && api.getNightGallery ? api.getNightGallery() : null;
    },
    () => {
      document.body.classList.remove('has-night-gallery');
    }
  );

  let activeGallerySlot = 'a';
  let nightGalleryTimer = null;
  let lastNightModeState = null;
  let isAdvancingNightGallery = false;

  async function advanceNightGallery() {
    if (isAdvancingNightGallery || !lastNightModeState || nightDeck.length === 0) return;
    isAdvancingNightGallery = true;

    try {
      await nightDeck.prepareNextTurn();
      if (!lastNightModeState || nightDeck.length === 0) return;

      const firstUrl = nightDeck.photos[nightDeck.pullIndex()];
      const first = await preloadImage(firstUrl);
      if (!lastNightModeState) return;

      const displayPhotos = [first];

      // If portrait, scan ahead up to 5 items to pair with a second portrait photo
      if (!first.isLandscape && nightDeck.length > 1) {
        const maxLookahead = Math.min(NIGHT_GALLERY_LOOKAHEAD, nightDeck.length - 1);
        for (let offset = 0; offset < maxLookahead; offset++) {
          const candidateIdx = (nightDeck.index + offset) % nightDeck.length;
          try {
            const candidate = await preloadImage(nightDeck.photos[candidateIdx]);
            if (!lastNightModeState) return;
            if (!candidate.isLandscape) {
              if (candidateIdx !== nightDeck.index) {
                const tmp = nightDeck.photos[nightDeck.index];
                nightDeck.photos[nightDeck.index] = nightDeck.photos[candidateIdx];
                nightDeck.photos[candidateIdx] = tmp;
              }
              nightDeck.pullIndex();
              displayPhotos.push(candidate);
              break;
            }
          } catch {
            // Ignore failed preload and keep looking
          }
        }
      }

      if (!lastNightModeState) return;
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
  }

  function stopNightGallery() {
    if (nightGalleryTimer) {
      clearInterval(nightGalleryTimer);
      nightGalleryTimer = null;
    }
  }

  function updateNightMode() {
    const active = isNightModeNow();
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
