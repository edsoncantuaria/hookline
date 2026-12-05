import os
from hookline.client import HooklineClient

client = HooklineClient(
    base_url=os.environ.get("HOOKLINE_URL", "http://127.0.0.1:3000"),
    api_key=os.environ.get("HOOKLINE_API_KEY", "hk_your_key_here"),
)

if __name__ == "__main__":
    result = client.send_message(
        application_uid=os.environ.get("HOOKLINE_APP_UID", "app_demo_billing"),
        event_type="invoice.paid",
        payload={"invoiceId": "inv_1001", "amount": 4900, "currency": "BRL"},
        idempotency_key="example-python-1",
    )
    print(result)
