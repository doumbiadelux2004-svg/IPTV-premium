const VoiceAssistant = (() => {
  let enabled = true;
  let speaking = false;
  let lastMessage = '';

  function getFrenchVoice() {
    if (!('speechSynthesis' in window)) return null;

    const voices = speechSynthesis.getVoices();

    return voices.find(v => v.lang === 'fr-FR') ||
           voices.find(v => v.lang.startsWith('fr')) ||
           null;
  }

  function speak(message, options = {}) {
    if (!enabled || !('speechSynthesis' in window)) return;

    if (speaking && lastMessage === message) return;

    speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(message);
    const voice = getFrenchVoice();

    if (voice) utterance.voice = voice;

    utterance.lang = 'fr-FR';
    utterance.rate = options.rate || 0.92;
    utterance.pitch = options.pitch || 0.90;
    utterance.volume = options.volume || 0.85;

    speaking = true;
    lastMessage = message;

    utterance.onend = () => {
      speaking = false;
    };

    utterance.onerror = () => {
      speaking = false;
    };

    speechSynthesis.speak(utterance);
  }

  function welcome() {
    speak('Bienvenue sur IPTV Premium. Votre expérience cinéma commence maintenant.');
  }

  function channel(name) {
    speak('Chaîne sélectionnée : ' + name + '. Chargement en cours.');
  }

  function playing() {
    speak('Lecture en cours.');
  }

  function error() {
    speak('Une erreur est survenue pendant le chargement de cette chaîne.');
  }

  function setEnabled(value) {
    enabled = Boolean(value);

    if (!enabled && 'speechSynthesis' in window) {
      speechSynthesis.cancel();
      speaking = false;
    }
  }

  function stop() {
    if ('speechSynthesis' in window) {
      speechSynthesis.cancel();
      speaking = false;
    }
  }

  return {
    speak,
    welcome,
    channel,
    playing,
    error,
    stop,
    setEnabled
  };
})();

if ('speechSynthesis' in window) {
  speechSynthesis.onvoiceschanged = () => {
    speechSynthesis.getVoices();
  };
}
