import React from 'react';
import ReactDOM from 'react-dom/client';

function App() {
  const [time, setTime] = React.useState(new Date());

  // Update time every second
  React.useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Weather icons mapping
  const getWeatherIcon = (wmoCode) => {
    const codes = {
      0: '🌤️', 1: '☀️', 2: '⛅', 3: '⛅', 45: '🌫️', 46: '🌫️',
      48: '🌫️', 51: '💧', 53: '💧', 55: '💧', 56: '💨',
      61: '🌧️', 63: '🌧️', 65: '🌧️', 66: '💨', 67: '💨',
      71: '❄️', 73: '❄️', 75: '❄️', 77: '❄️',
      80: '🌧️', 81: '🌧️', 82: '🌧️', 85: '❄️', 86: '❄️',
      95: '⚡', 96: '⚡', 97: '⛈️', 99: '⚡'
    };
    return codes[wmoCode] || '☁️';
  };

  // Convert Celsius to Fahrenheit
  const celsiusToFahrenheit = (c) => Math.round(c * 1.8) + 32;

  return (
    <div className="app">
      {/* Top row */}
      <div className="top-row">
        {/* Clock section */}
        <div className="clock-section">
          <div className="clock">{String(time.getHours()).padStart(2, '0')}:{String(time.getMinutes()).padStart(2, '0')}</div>
          <div className="date-line">{time.toLocaleDateString('en-US', { weekday: 'long', month: 'long', year: 'numeric' })}</div>
        </div>

        {/* Weather section */}
        <div className="today-weather-section">
          <div id="weather-placeholder"></div>
        </div>
      </div>

      {/* Forecast section */}
      <div id="forecast-container" className="forecast-section">
        {/* 5-day forecast rendered here */}
      </div>

      {/* Calendar section */}
      <div id="calendar-section" className="calendar-section">
        <div className="calendar-placeholder">📅 Calendar Placeholder</div>
      </div>
    </div>
  );
}

export default App;
