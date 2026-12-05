import json
from pathlib import Path

import pytest

from hookline.signature import sign_webhook, verify_webhook_signature

VECTORS = json.loads((Path(__file__).resolve().parents[3] / "test-vectors.json").read_text())
SECRET = VECTORS["secret"]
PREVIOUS_SECRET = VECTORS["previousSecret"]


@pytest.mark.parametrize("vector", VECTORS["vectors"], ids=[v["name"] for v in VECTORS["vectors"]])
def test_shared_vectors(vector):
    result = verify_webhook_signature(
        [SECRET],
        vector["msgId"],
        vector["timestamp"],
        vector["payload"],
        vector["signature"],
        now_seconds=vector["nowSeconds"],
    )
    assert result is vector["valid"]


def test_signs_first_vector_exactly():
    first = VECTORS["vectors"][0]
    assert sign_webhook(SECRET, first["msgId"], first["timestamp"], first["payload"]) == first["signature"]


def test_previous_secret_is_rejected_alone_and_accepted_in_rotation():
    first = VECTORS["vectors"][0]
    args = (first["msgId"], first["timestamp"], first["payload"], first["signature"])
    assert verify_webhook_signature([PREVIOUS_SECRET], *args, now_seconds=first["nowSeconds"]) is False
    assert (
        verify_webhook_signature([PREVIOUS_SECRET, SECRET], *args, now_seconds=first["nowSeconds"]) is True
    )
