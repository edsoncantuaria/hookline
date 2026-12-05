import os
from hookline.signature import verify_webhook_signature

secret = os.environ.get("HOOKLINE_ENDPOINT_SECRET", "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw")
ok = verify_webhook_signature(
    [secret],
    "msg_p5jXN8AQM9LWM0D4loKWxJek",
    1614265330,
    '{"test": 2432232314}',
    "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=",
    now_seconds=1614265330,
)
print({"ok": ok})
