"""Indian-language speech to text for FEMME (S1c). Run by the backend as a command, with fixed arguments and no shell:

    python transcribe.py --models <folder holding te/ kn/ hi/> --wav <16 kHz mono wav>

Prints one line of JSON: {"candidates": [{"language": "te", "text": "...", "confidence": 0.93}, ...]}. Each model hears the
recording; the backend keeps the most confident. "confidence" is exp(mean log-probability of the frames that wrote a letter),
a number from 0 to 1 that is high when the model is sure of what it wrote. Nothing is written to disk; no network is used.
"""
import argparse
import json
import math
import sys

LANGUAGES = ("te", "kn", "hi")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--models", required=True)
    parser.add_argument("--wav", required=True)
    args = parser.parse_args()

    import onnx_asr  # imported late so that --help works without it

    candidates = []
    for language in LANGUAGES:
        model = onnx_asr.load_model("nemo-conformer-ctc", f"{args.models}/{language}", quantization="int8")
        seen = {}
        encode = model.asr._encode

        def spy(features, lengths, *rest, _encode=encode, _seen=seen, **kwargs):
            logprobs, out_lengths = _encode(features, lengths, *rest, **kwargs)
            _seen["logprobs"], _seen["length"] = logprobs, out_lengths
            return logprobs, out_lengths

        model.asr._encode = spy
        text = model.recognize(args.wav)
        text = text if isinstance(text, str) else str(text)
        confidence = 0.0
        if "logprobs" in seen:
            frames = seen["logprobs"][0][: int(seen["length"][0])]
            best, chosen, blank = frames.max(axis=-1), frames.argmax(axis=-1), frames.shape[-1] - 1
            wrote = chosen != blank
            if wrote.any():
                confidence = math.exp(float(best[wrote].mean()))
        candidates.append({"language": language, "text": text.strip(), "confidence": round(confidence, 4)})
    sys.stdout.write(json.dumps({"candidates": candidates}, ensure_ascii=False) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
