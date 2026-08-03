(function installNaverMapsStub() {
  if (window.naver && window.naver.maps) return;

  class LatLng {
    constructor(lat, lng) {
      this._lat = lat;
      this._lng = lng;
    }
    lat() {
      return this._lat;
    }
    lng() {
      return this._lng;
    }
  }

  class LatLngBounds {
    constructor(sw, ne) {
      this._sw = sw;
      this._ne = ne;
    }
    getSW() {
      return this._sw;
    }
    getNE() {
      return this._ne;
    }
  }

  class FakeMap {
    constructor(container, options) {
      this.container = container;
      this.center = options.center;
      this.zoom = options.zoom;
      this.listeners = new Map();
      container.style.position = 'relative';
      container.style.overflow = 'hidden';
      container.style.backgroundColor = '#d9e5d4';
      container.style.backgroundImage =
        'linear-gradient(28deg, transparent 47%, rgba(255,255,255,.85) 48%, rgba(255,255,255,.85) 52%, transparent 53%),' +
        'linear-gradient(115deg, transparent 47%, rgba(53,88,244,.16) 48%, rgba(53,88,244,.16) 51%, transparent 52%),' +
        'linear-gradient(rgba(19,34,29,.08) 1px, transparent 1px),' +
        'linear-gradient(90deg, rgba(19,34,29,.08) 1px, transparent 1px)';
      container.style.backgroundSize = '240px 180px, 310px 220px, 32px 32px, 32px 32px';
    }

    addListener(name, callback) {
      const listener = {target: this, name, callback, domHandler: null, timer: null};
      this.listeners.set(listener, listener);
      if (name === 'bounds_changed') listener.timer = window.setTimeout(callback, 20);
      if (name === 'mousemove') {
        listener.domHandler = () => callback({coord: new LatLng(37.55, 127.04)});
        this.container.addEventListener('mousemove', listener.domHandler);
      }
      return listener;
    }

    removeListener(input) {
      const listeners = Array.isArray(input) ? input : [input];
      for (const listener of listeners) {
        if (!listener) continue;
        if (listener.timer) window.clearTimeout(listener.timer);
        if (listener.domHandler) this.container.removeEventListener('mousemove', listener.domHandler);
        this.listeners.delete(listener);
      }
    }

    destroy() {
      this.removeListener(Array.from(this.listeners.values()));
    }

    getBounds() {
      return new LatLngBounds(new LatLng(37.45, 126.82), new LatLng(37.7, 127.15));
    }

    getZoom() {
      return this.zoom;
    }

    setZoom(zoom) {
      this.zoom = zoom;
    }

    panTo(position) {
      this.center = position;
    }
  }

  class Marker {
    constructor(options) {
      this.options = options;
      this.position = options.position;
      this._element = null;
      this._render();
    }

    _render() {
      if (!this.options.map || !this.options.icon || !this.options.icon.content) return;
      if (!this._element) {
        this._element = document.createElement('div');
        this._element.dataset.testid = 'naver-marker-overlay';
        this._element.style.position = 'absolute';
        this.options.map.container.appendChild(this._element);
      }
      const latOffset = Math.abs(Math.round((this.position.lat() - 37.5) * 1000));
      const lngOffset = Math.abs(Math.round((this.position.lng() - 126.9) * 1000));
      this._element.style.left = `${30 + (lngOffset % 55)}%`;
      this._element.style.top = `${30 + (latOffset % 45)}%`;
      this._element.style.zIndex = String(this.options.zIndex || 100);
      this._element.style.opacity = String(this.options.opacity ?? 1);
      this._element.innerHTML = this.options.icon.content;
    }

    setMap(map) {
      this.options.map = map;
      if (!map && this._element) {
        this._element.remove();
        this._element = null;
      } else {
        this._render();
      }
    }

    setPosition(position) {
      this.position = position;
      this._render();
    }

    setIcon(icon) {
      this.options.icon = icon;
      this._render();
    }

    setOpacity(opacity) {
      this.options.opacity = opacity;
      if (this._element) this._element.style.opacity = String(opacity);
    }

    setZIndex(zIndex) {
      this.options.zIndex = zIndex;
      if (this._element) this._element.style.zIndex = String(zIndex);
    }
  }

  class Rectangle {
    constructor(options) {
      this.options = options;
      this._element = null;
      this._render();
    }

    _render() {
      if (!this.options.map) return;
      if (!this._element) {
        this._element = document.createElement('div');
        this._element.dataset.testid = 'remote-viewport';
        this._element.style.position = 'absolute';
        this._element.style.inset = '12%';
        this._element.style.pointerEvents = 'none';
        this._element.style.zIndex = '80';
        this.options.map.container.appendChild(this._element);
      }
      this._element.style.border = `${this.options.strokeWeight || 2}px solid ${this.options.strokeColor || '#3558f4'}`;
      this._element.style.opacity = String(this.options.strokeOpacity ?? 1);
    }

    setMap(map) {
      this.options.map = map;
      if (!map && this._element) {
        this._element.remove();
        this._element = null;
      } else {
        this._render();
      }
    }

    setBounds(bounds) {
      this.options.bounds = bounds;
    }

    setOptions(keyOrOptions, value) {
      if (typeof keyOrOptions === 'string') this.options[keyOrOptions] = value;
      else Object.assign(this.options, keyOrOptions);
      this._render();
    }
  }

  class Circle {
    constructor(options) {
      this.options = options;
      this.center = options.center;
      this._element = null;
      this._render();
    }

    _render() {
      if (!this.options.map) return;
      if (!this._element) {
        this._element = document.createElement('div');
        this._element.dataset.testid = 'current-location-overlay';
        this._element.style.position = 'absolute';
        this._element.style.left = '50%';
        this._element.style.top = '50%';
        this._element.style.width = '34px';
        this._element.style.height = '34px';
        this._element.style.borderRadius = '50%';
        this._element.style.transform = 'translate(-50%, -50%)';
        this._element.style.pointerEvents = 'none';
        this._element.style.zIndex = '90';
        this.options.map.container.appendChild(this._element);
      }
      this._element.style.border = `${this.options.strokeWeight || 2}px solid ${this.options.strokeColor || '#3558f4'}`;
      this._element.style.background = this.options.fillColor || '#3558f4';
      this._element.style.opacity = String(this.options.fillOpacity ?? 0.22);
    }

    setMap(map) {
      this.options.map = map;
      if (!map && this._element) {
        this._element.remove();
        this._element = null;
      } else {
        this._render();
      }
    }

    setCenter(center) {
      this.center = center;
      this._render();
    }
  }

  class Polyline {
    constructor(options) {
      this.options = options;
      this._element = null;
      this._render();
    }

    _render() {
      if (!this.options.map) return;
      if (!this._element) {
        this._element = document.createElement('div');
        this._element.dataset.testid = 'trip-route-overlay';
        this._element.style.position = 'absolute';
        this._element.style.left = '30%';
        this._element.style.top = '42%';
        this._element.style.width = '42%';
        this._element.style.height = '6px';
        this._element.style.transform = 'rotate(-18deg)';
        this._element.style.transformOrigin = 'left center';
        this._element.style.pointerEvents = 'none';
        this.options.map.container.appendChild(this._element);
      }
      this._element.style.zIndex = String(this.options.zIndex || 175);
      this._element.style.background = this.options.strokeColor || '#3558F4';
      this._element.style.opacity = String(this.options.strokeOpacity ?? 0.9);
      this._element.style.border = '1px dashed #13221D';
    }

    setMap(map) {
      this.options.map = map;
      if (!map && this._element) {
        this._element.remove();
        this._element = null;
      } else {
        this._render();
      }
    }
  }

  class Point {
    constructor(x, y) {
      this.x = x;
      this.y = y;
    }
  }

  window.naver = {
    maps: {
      Map: FakeMap,
      LatLng,
      LatLngBounds,
      Marker,
      Rectangle,
      Circle,
      Polyline,
      Point,
      Event: {
        addListener(target, name, callback) {
          if (target && target._element && name === 'click') {
            target._element.addEventListener('click', callback);
          }
          return {target, name, callback};
        },
        removeListener(listener) {
          if (listener && listener.target && listener.target._element && listener.name === 'click') {
            listener.target._element.removeEventListener('click', listener.callback);
          }
        },
      },
    },
  };
})();
