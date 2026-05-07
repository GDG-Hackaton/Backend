import crypto from "crypto";
import { env } from "../config/env.js";

function createLocalReference(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

function isProviderConfigured(provider) {
  if (provider === "chapa") {
    return Boolean(env.CHAPA_SECRET_KEY);
  }
  if (provider === "telebirr") {
    return Boolean(env.TELEBIRR_APP_ID && env.TELEBIRR_APP_KEY);
  }
  return false;
}

async function createIntent({ provider, amount, currency, metadata }) {
  const reference = createLocalReference(provider.toUpperCase());
  const configured = isProviderConfigured(provider);

  // Safe default: no external charge if credentials are missing.
  if (!configured) {
    return {
      provider,
      reference,
      status: "pending_provider_setup",
      checkoutUrl: null,
      metadata: {
        ...metadata,
        providerConfigured: false,
      },
    };
  }

  // Future integration hook: replace with real API calls.
  const checkoutUrl =
    provider === "telebirr"
      ? `https://telebirr.com/checkout/${reference}`
      : `https://checkout.chapa.co/checkout/${reference}`;

  return {
    provider,
    reference,
    status: "initiated",
    checkoutUrl,
    metadata: {
      ...metadata,
      providerConfigured: true,
      amount,
      currency,
    },
  };
}

function verifyWebhookSignature(provider, payload, signature = "") {
  if (provider === "chapa" && env.CHAPA_WEBHOOK_SECRET) {
    const hash = crypto
      .createHmac("sha256", env.CHAPA_WEBHOOK_SECRET)
      .update(payload)
      .digest("hex");
    return hash === signature;
  }

  if (provider === "telebirr" && env.TELEBIRR_WEBHOOK_SECRET) {
    const hash = crypto
      .createHmac("sha256", env.TELEBIRR_WEBHOOK_SECRET)
      .update(payload)
      .digest("hex");
    return hash === signature;
  }

  // In setup mode, we intentionally allow soft verification for local testing.
  return true;
}

function getProviderStatus() {
  return {
    chapa: { configured: isProviderConfigured("chapa") },
    telebirr: { configured: isProviderConfigured("telebirr") },
  };
}

export const paymentGateway = {
  createIntent,
  verifyWebhookSignature,
  getProviderStatus,
};

export default paymentGateway;
