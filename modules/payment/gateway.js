// Use the documented HTTP methods directly. sslcommerz-lts 1.2.0 forces POST
// even for validation GETs and can return an Error as a successful response.
export function sslCommerz(env = process.env) {
  const live = env.SSLCOMMERZ_STORE_IS_LIVE === "true";
  const host = live ? "https://securepay.sslcommerz.com" : "https://sandbox.sslcommerz.com";
  const credentials = { store_id: env.SSLCOMMERZ_STORE_ID, store_passwd: env.SSLCOMMERZ_STORE_PASS };
  const origin = env.PAYMENT_CALLBACK_ORIGIN || "http://localhost:" + (env.PORT || 8000);
  const configured = Boolean(credentials.store_id && credentials.store_passwd &&
    ["true", "false"].includes(env.SSLCOMMERZ_STORE_IS_LIVE) &&
    (!live || (origin.startsWith("https://") && env.BETTER_AUTH_URL?.startsWith("https://"))));

  async function request(path, data, post = false) {
    if (!configured) throw new Error("Payment gateway unavailable");
    const params = new URLSearchParams({ ...credentials, ...data });
    const url = new URL(path, host);
    if (!post) url.search = params.toString();
    const response = await fetch(url, {
      method: post ? "POST" : "GET", body: post ? params : undefined,
      redirect: "error", signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error("Gateway request failed");
    return response.json();
  }

  return {
    live, configured,
    async init(payment, email) {
      const { name, address, city, postcode, phone } = payment.shippingAddress;
      const base = new URL("/api/payments/", origin).href;
      const callback = action => base + action + "?id=" + payment.transactionId;
      const data = await request("/gwprocess/v4/api.php", {
        tran_id: payment.transactionId, total_amount: payment.amount.toFixed(2), currency: "BDT",
        success_url: callback("success"), fail_url: callback("fail"), cancel_url: callback("cancel"),
        ipn_url: base + "ipn", emi_option: 0, product_name: payment.title.slice(0, 100),
        product_category: payment.category, product_profile: "general", num_of_item: 1,
        cus_name: name, cus_email: email, cus_phone: phone, cus_add1: address,
        cus_city: city, cus_state: city, cus_postcode: postcode, cus_country: "Bangladesh",
        shipping_method: "YES", ship_name: name, ship_add1: address, ship_city: city,
        ship_state: city, ship_postcode: postcode, ship_country: "Bangladesh",
      }, true);
      if (data.status !== "SUCCESS" || !data.sessionkey ||
        new URL(data.GatewayPageURL).origin !== host) throw new Error("Gateway initialization failed");
      return { sessionKey: data.sessionkey, gatewayUrl: data.GatewayPageURL };
    },
    validate: val_id => request("/validator/api/validationserverAPI.php", { val_id, v: 1, format: "json" }),
    query: sessionkey => request("/validator/api/merchantTransIDvalidationAPI.php", {
      sessionkey, v: 1, format: "json",
    }),
  };
}
