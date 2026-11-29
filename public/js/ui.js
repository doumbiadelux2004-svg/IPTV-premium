const IPTVUI = (() => {
  let voiceEnabled = true;
  let soundEnabled = true;

  function selectChannel(name) {
    if (soundEnabled) SoundManager.play('channel');
    if (voiceEnabled) VoiceAssistant.channel(name);
  }

  function announcePlaying() {
    if (soundEnabled) SoundManager.play('select');
    if (voiceEnabled) VoiceAssistant.playing();
  }

  function announceError() {
    if (soundEnabled) SoundManager.play('error');
    if (voiceEnabled) VoiceAssistant.error();
  }

  function welcome() {
    if (soundEnabled) SoundManager.play('cinematic');
    if (voiceEnabled) VoiceAssistant.welcome();
  }

  function toggleSound() {
    soundEnabled = !soundEnabled;
    SoundManager.setEnabled(soundEnabled);
    return soundEnabled;
  }

  function toggleVoice() {
    voiceEnabled = !voiceEnabled;
    VoiceAssistant.setEnabled(voiceEnabled);
    return voiceEnabled;
  }

  return {
    selectChannel,
    announcePlaying,
    announceError,
    welcome,
    toggleSound,
    toggleVoice
  };
})();
