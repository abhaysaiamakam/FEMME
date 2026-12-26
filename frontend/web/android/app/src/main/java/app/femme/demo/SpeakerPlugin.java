package app.femme.demo;

import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/** Reads an answer aloud with a voice installed on the phone. A voice that would send her words away is never offered or used. */
@CapacitorPlugin(name = "Speaker")
public class SpeakerPlugin extends Plugin {

    private TextToSpeech speech;
    private boolean ready = false;
    private final List<PluginCall> waiting = new ArrayList<>();
    private PluginCall reading;
    private String last = "";
    private int turn = 0;

    private static boolean here(Voice voice) {
        Set<String> features = voice.getFeatures();
        return !voice.isNetworkConnectionRequired() && (features == null || !features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED));
    }

    @PluginMethod
    public synchronized void voices(PluginCall call) {
        if (ready) {
            tell(call);
            return;
        }
        waiting.add(call);
        if (speech != null) return;
        speech = new TextToSpeech(getContext(), (status) -> {
            synchronized (this) {
                ready = status == TextToSpeech.SUCCESS;
                if (ready) speech.setOnUtteranceProgressListener(listener);
                else speech = null;
                for (PluginCall one : waiting) {
                    if (ready) tell(one);
                    else one.reject("No voice");
                }
                waiting.clear();
            }
        });
    }

    private void tell(PluginCall call) {
        JSArray list = new JSArray();
        Set<Voice> all = null;
        try {
            all = speech.getVoices();
        } catch (RuntimeException error) {
            // some engines fail here; she is told there is no voice
        }
        if (all != null) for (Voice voice : all) {
            if (here(voice)) list.put(new JSObject().put("id", voice.getName()).put("name", voice.getName()).put("lang", voice.getLocale().toLanguageTag()));
        }
        call.resolve(new JSObject().put("voices", list));
    }

    @PluginMethod
    public synchronized void speak(PluginCall call) {
        JSArray parts = call.getArray("parts");
        Voice chosen = null;
        if (ready && parts != null) for (Voice voice : speech.getVoices()) if (here(voice) && voice.getName().equals(call.getString("voice"))) chosen = voice;
        if (chosen == null) {
            call.reject("No voice");
            return;
        }
        quiet();
        speech.setVoice(chosen);
        speech.setSpeechRate(Math.max(0.5f, Math.min(1.5f, call.getFloat("rate", 1f))));
        speech.setPitch(Math.max(0.6f, Math.min(1.5f, call.getFloat("pitch", 1f))));
        reading = call;
        turn += 1;
        last = turn + "-" + (parts.length() - 1);
        for (int i = 0; i < parts.length(); i += 1) {
            String part = parts.optString(i);
            speech.speak(part.substring(0, Math.min(part.length(), TextToSpeech.getMaxSpeechInputLength() - 1)), i == 0 ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD, new Bundle(), turn + "-" + i);
        }
    }

    @PluginMethod
    public synchronized void stop(PluginCall call) {
        quiet();
        call.resolve();
    }

    private synchronized void quiet() {
        PluginCall was = reading;
        reading = null;
        last = "";
        if (speech != null) speech.stop();
        if (was != null) was.resolve();
    }

    private synchronized void ended(String id) {
        if (!id.equals(last) || reading == null) return;
        PluginCall was = reading;
        reading = null;
        was.resolve();
    }

    private final UtteranceProgressListener listener = new UtteranceProgressListener() {
        @Override
        public void onStart(String id) {}

        @Override
        public void onDone(String id) {
            ended(id);
        }

        @Override
        public void onError(String id) {
            ended(id);
        }
    };

    /** Her answers are not read out once she has left the app. */
    @Override
    protected void handleOnPause() {
        quiet();
        super.handleOnPause();
    }

    @Override
    protected synchronized void handleOnDestroy() {
        quiet();
        if (speech != null) speech.shutdown();
        speech = null;
        ready = false;
        super.handleOnDestroy();
    }
}
