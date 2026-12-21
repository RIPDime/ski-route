package io.github.ripdime.skiroute;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import java.util.Locale;

/** Korean text-to-speech on the navigation audio channel (plays through AirPods, ducks music). */
final class Speaker {
    private static Speaker instance;
    private final TextToSpeech tts;
    private final AudioManager audio;
    private final AudioFocusRequest focus;
    private volatile String state = "init";   // init | ok | missing | error
    private int seq = 0;

    static synchronized Speaker get(Context c) {
        if (instance == null) instance = new Speaker(c.getApplicationContext());
        return instance;
    }

    private Speaker(Context c) {
        audio = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
        AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build();
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                .setAudioAttributes(attrs)
                .build();
        tts = new TextToSpeech(c, status -> {
            if (status != TextToSpeech.SUCCESS) { state = "error"; return; }
            int r = getTts().setLanguage(Locale.KOREAN);
            state = (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) ? "missing" : "ok";
        });
        tts.setAudioAttributes(attrs);
        tts.setSpeechRate(1.05f);
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) { }
            @Override public void onDone(String id) { if (!tts.isSpeaking()) audio.abandonAudioFocusRequest(focus); }
            @Override public void onError(String id) { audio.abandonAudioFocusRequest(focus); }
        });
    }

    private TextToSpeech getTts() { return tts; }

    String state() { return state; }

    void speak(String text, boolean urgent) {
        if (text == null || text.isEmpty()) return;
        audio.requestAudioFocus(focus);
        tts.speak(text, urgent ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD, null, "u" + (seq++));
    }

    void stop() {
        tts.stop();
        audio.abandonAudioFocusRequest(focus);
    }
}
