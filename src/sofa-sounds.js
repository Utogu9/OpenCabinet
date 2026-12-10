// Short synthesized cues, with no media load on the navigation path.
(() => {
  const defaults = Object.freeze({ enabled: true, volume: 25 });
  const cues = {
    move: [[540, 0, .048]],
    accept: [[520, 0, .065], [740, .04, .085]],
    back: [[540, 0, .058], [370, .036, .075]],
  };

  function normalize(value) {
    return {
      enabled: typeof value?.enabled === 'boolean' ? value.enabled : defaults.enabled,
      volume: Number.isFinite(value?.volume) ? Math.round(Math.max(0, Math.min(100, value.volume))) : defaults.volume,
    };
  }

  function create(window, getSettings) {
    let audio = null;
    let lastMove = -Infinity;
    let resuming = false;

    function unlock() {
      const { enabled, volume } = normalize(getSettings());
      if (!enabled || !volume || resuming) return;
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      try {
        audio ??= new AudioContext();
        if (audio.state === 'running') return;
        const context = audio;
        resuming = true;
        void context.resume().catch(() => {}).finally(() => {
          if (audio === context) resuming = false;
        });
      } catch {
        resuming = false;
      }
    }

    function play(name) {
      const { enabled, volume } = normalize(getSettings());
      const notes = cues[name];
      if (!enabled || !volume || !notes || audio?.state !== 'running') return;
      const now = audio.currentTime;
      if (name === 'move') {
        if (now - lastMove < .055) return;
        lastMove = now;
      }
      for (const [frequency, delay, length] of notes) {
        const oscillator = audio.createOscillator();
        const envelope = audio.createGain();
        const start = now + delay;
        oscillator.type = 'sine';
        oscillator.frequency.value = frequency;
        envelope.gain.setValueAtTime(0, start);
        envelope.gain.linearRampToValueAtTime(volume * .0018, start + .006);
        envelope.gain.linearRampToValueAtTime(0, start + length);
        oscillator.connect(envelope).connect(audio.destination);
        oscillator.onended = () => { oscillator.disconnect(); envelope.disconnect(); };
        oscillator.start(start);
        oscillator.stop(start + length);
      }
    }

    function close() {
      const context = audio;
      audio = null;
      resuming = false;
      lastMove = -Infinity;
      // Leave enough time for the closing cue to finish before freeing audio.
      if (context) window.setTimeout(() => { void context.close().catch(() => {}); }, 130);
    }

    return { unlock, play, close };
  }

  globalThis.OpenCabinetSofaSounds = { create, defaults, normalize };
})();
