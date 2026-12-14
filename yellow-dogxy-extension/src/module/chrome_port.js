// A wrapper around type Port in Chromium Extension API.
// https://developer.chrome.com/extensions/runtime#type-Port
//
// Please wrap any Port object in this class BEFORE adding listeners. Adding
// listeners to events of raw Port objects should be avoided to minimize the risk
// of memory leaks. See the comments of the TrackedEvent class for more details.
let ChromePort;
module.exports = (ChromePort = class ChromePort {
  constructor(port) {
    this.port = port;
    this.name = this.port.name;
    this.sender = this.port.sender;

    this.disconnect = this.port.disconnect.bind(this.port);
    this.postMessage = (...args) => {
      try {
        return this.port.postMessage(...Array.from(args || []));
      } catch (_) {
        return;
      }
    };

    this.onMessage = new TrackedEvent(this.port.onMessage);
    this.onDisconnect = new TrackedEvent(this.port.onDisconnect);
    this.onDisconnect.addListener(() => {
      // A missing peer (SwitchySharp is optional) sets lastError on disconnect.
      // Leaving it unread makes Chrome record an extension error.
      void chrome.runtime.lastError;
      this.dispose();
    });
  }

  dispose() {
    this.onMessage.dispose();
    return this.onDisconnect.dispose();
  }
});

// A wrapper around chrome.Event.
// https://developer.chrome.com/extensions/events#type-Event
//
// ALL event listeners MUST be manually removed before disposing any Event or
// object containing Event, such as Port. Otherwise, a memory leak will happen.
// https://code.google.com/p/chromium/issues/detail?id=320723
//
// TrackedEvent helps to solve this problem by keeping track of all listeners
// installed and removes them when the #dispose method is called.
// Don't forget to call #dispose when this TrackedEvent is not needed any more.
class TrackedEvent {
  constructor(event) {
    this.event = event;
    this.callbacks = [];
    const mes = ['hasListener', 'hasListeners', 'addRules', 'getRules', 'removeRules'];
    for (var methodName of Array.from(mes)) {
      var method = this.event[methodName];
      if (method != null) {
        this[methodName] = method.bind(this.event);
      }
    }
  }

  addListener(callback) {
    this.event.addListener(callback);
    this.callbacks.push(callback);
    return this;
  }

  removeListener(callback) {
    this.event.removeListener(callback);
    const i = this.callbacks.indexOf(callback);
    if (i >= 0) { this.callbacks.splice(i, 1); }
    return this;
  }

  /**
   * Removes all listeners added via this TrackedEvent instance.
   * Note: Won't remove listeners added via other TrackedEvent or raw Event.
   */
  removeAllListeners() {
    for (var callback of Array.from(this.callbacks)) {
      this.event.removeListener(callback);
    }
    this.callbacks = [];
    return this;
  }
  
  /**
   * Removes all listeners added via this TrackedEvent instance and prevent any
   * further listeners from being added. It is considered safe to nullify any
   * references to this instance and the underlying Event without causing leaks.
   * This should be the last method called in the lifetime of TrackedEvent.
   *
   * Throws if the underlying raw Event object still has listeners. This can
   * happen when listeners have been added via other TrackedEvents or raw Event.
   */
  dispose() {
    this.removeAllListeners();
    if (this.event.hasListeners?.()) {
      throw new Error("Underlying Event still has listeners!");
    }
    this.event = null;
    return this.callbacks = null;
  }
}
