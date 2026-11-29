const SoundManager = (() => {
  let audioContext = null;
  let enabled = true;
  let masterVolume = 0.18;

  function init() {
    if (!audioContext) {
      const AudioContextClass =
        window.AudioContext || window.webkitAudioContext;

      if (AudioContextClass) {
        audioContext = new AudioContextClass();
      }
    }

    if (audioContext && audioContext.state === 'suspended') {
      audioContext.resume();
    }
  }

  function tone(frequency, duration, type = 'sine', volume = 0.12, delay = 0) {
    if (!enabled) return;

    init();
    if (!audioContext) return;

    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    const start = audioContext.currentTime + delay;

    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);

    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.001, volume * masterVolume),
      start + 0.025
    );
    gain.gain.exponentialRampToValueAtTime(
      0.001,
      start + duration
    );

    oscillator.connect(gain);
    gain.connect(audioContext.destination);

    oscillator.start(start);
    oscillator.stop(start + duration + 0.03);
  }

  function play(name) {
    switch (name) {
      case 'click':
        tone(650, 0.08, 'sine', 0.08);
        break;

      case 'select':
        tone(520, 0.10, 'sine', 0.10);
        tone(780, 0.13, 'sine', 0.08, 0.07);
        break;

      case 'open':
        tone(440, 0.18, 'sine', 0.08);
        tone(660, 0.22, 'sine', 0.10, 0.12);
        tone(880, 0.28, 'sine', 0.08, 0.25);
        break;

      case 'channel':
        tone(480, 0.12, 'triangle', 0.08);
        tone(720, 0.18, 'triangle', 0.10, 0.09);
        break;

      case 'error':
        tone(220, 0.22, 'triangle', 0.12);
        tone(165, 0.28, 'triangle', 0.12, 0.16);
        break;

      case 'cinematic':
        tone(130.81, 0.65, 'sine', 0.10);
        tone(196.00, 0.75, 'sine', 0.08, 0.18);
        tone(261.63, 0.90, 'sine', 0.06, 0.38);
        break;
    }
  }

  function setEnabled(value) {
    enabled = Boolean(value);
  }

  function setVolume(value) {
    masterVolume = Math.max(0, Math.min(1, Number(value)));
  }

  return {
    init,
    play,
    setEnabled,
    setVolume
  };
})();

document.addEventListener('pointerdown', () => {
  SoundManager.init();
}, { once: true });
