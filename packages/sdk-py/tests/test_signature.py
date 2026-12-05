from hookline.signature import sign_webhook, verify_webhook_signature

OFFICIAL_SECRET = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw"
OFFICIAL_MSG_ID = "msg_p5jXN8AQM9LWM0D4loKWxJek"
OFFICIAL_TIMESTAMP = 1614265330
OFFICIAL_PAYLOAD = '{"test": 2432232314}'
OFFICIAL_SIGNATURE = "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE="


def test_official_vector_sign():
    sig = sign_webhook(OFFICIAL_SECRET, OFFICIAL_MSG_ID, OFFICIAL_TIMESTAMP, OFFICIAL_PAYLOAD)
    assert sig == OFFICIAL_SIGNATURE


def test_official_vector_verify():
    ok = verify_webhook_signature([OFFICIAL_SECRET], OFFICIAL_MSG_ID, OFFICIAL_TIMESTAMP, OFFICIAL_PAYLOAD, OFFICIAL_SIGNATURE, now_seconds=OFFICIAL_TIMESTAMP)
    assert ok is True


def test_rejects_tampered_payload():
    ok = verify_webhook_signature([OFFICIAL_SECRET], OFFICIAL_MSG_ID, OFFICIAL_TIMESTAMP, '{"test": 0}', OFFICIAL_SIGNATURE, now_seconds=OFFICIAL_TIMESTAMP)
    assert ok is False
