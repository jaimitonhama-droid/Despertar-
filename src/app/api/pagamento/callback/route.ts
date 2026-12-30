import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import {
  getZumboPayConfig,
  getNetShopConfig,
  consultarCobrancaNetShop,
  confirmarPedidoNoFirestore,
  recusarPedidoNoFirestore,
} from "@/lib/gateways";

interface WebhookDataPayload {
  id?: string;
  transaction_id?: string;
  source_id?: string;
  reference?: string;
  status?: string;
  failure_reason?: string;
  failed_reason?: string;
  provider?: {
    transactionID?: string;
    responseDesc?: string;
  };
}

interface WebhookBodyPayload {
  id?: string;
  event?: string;
  type?: string;
  source_id?: string;
  reference?: string;
  status?: string;
  failure_reason?: string;
  failed_reason?: string;
  data?: WebhookDataPayload;
}

function verificarAssinaturaHmac(
  rawBody: string,
  signatureHeader: string,
  secret: string
): boolean {
  try {
    const cleanSig = signatureHeader.replace(/^sha256=/, "").trim();
    const expectedSignature = crypto
      .createHmac("sha256", secret)
      .update(rawBody)
      .digest("hex");

    const sigBuffer = Buffer.from(cleanSig, "hex");
    const expBuffer = Buffer.from(expectedSignature, "hex");

    if (sigBuffer.length !== expBuffer.length) return false;
    return crypto.timingSafeEqual(sigBuffer, expBuffer);
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    let body: WebhookBodyPayload = {};
    try {
      body = JSON.parse(rawBody) as WebhookBodyPayload;
    } catch {
      return NextResponse.json(
        { erro: "Payload JSON inválido." },
        { status: 400 }
      );
    }

    const netshopSig = req.headers.get("x-netshop-signature") || "";
    const zumboSig =
      req.headers.get("x-zumbopay-signature") ||
      req.headers.get("x-webhook-signature") ||
      req.headers.get("x-signature") ||
      "";

    const netshopCfg = getNetShopConfig();
    const zumboCfg = getZumboPayConfig();

    const event = body.event || body.type || "";
    const isNetShopPayload =
      Boolean(netshopSig) ||
      event.startsWith("charge.") ||
      String(body.id || body.data?.id || "").startsWith("ch_");

    // Valida assinatura HMAC quando configurada
    if (isNetShopPayload && netshopSig && netshopCfg.webhookSecret) {
      if (
        !verificarAssinaturaHmac(rawBody, netshopSig, netshopCfg.webhookSecret)
      ) {
        console.warn("[DESPERTAR Webhook] Assinatura NetShop inválida.");
        return NextResponse.json(
          { erro: "Assinatura inválida." },
          { status: 401 }
        );
      }
    } else if (!isNetShopPayload && zumboSig && zumboCfg.webhookSecret) {
      if (!verificarAssinaturaHmac(rawBody, zumboSig, zumboCfg.webhookSecret)) {
        console.warn("[DESPERTAR Webhook] Assinatura ZumboPay inválida.");
        return NextResponse.json(
          { erro: "Assinatura inválida." },
          { status: 401 }
        );
      }
    }

    const data: WebhookDataPayload = body.data || body;
    const pedidoId =
      data.source_id ||
      data.reference ||
      body.source_id ||
      body.reference;

    if (!pedidoId) {
      console.warn("[DESPERTAR Webhook] Evento recebido sem pedidoId.");
      return NextResponse.json({ recebido: true, nota: "Sem pedidoId" });
    }

    // Se for webhook da NetShop sem segredo HMAC configurado, confirma a veracidade na API NetShop
    let statusVerificado = data.status?.toUpperCase() || "";
    let transacaoId =
      data.provider?.transactionID ||
      data.id ||
      data.transaction_id ||
      `TX-${Date.now()}`;
    let motivoFalha =
      data.failed_reason ||
      data.failure_reason ||
      data.provider?.responseDesc ||
      "Transação não concluída";

    let reconciliadoNetShop = false;

    if (isNetShopPayload && (!netshopCfg.webhookSecret || !netshopSig)) {
      const consulta =
        (await consultarCobrancaNetShop(String(data.id || pedidoId))) ||
        (data.id && data.id !== pedidoId
          ? await consultarCobrancaNetShop(pedidoId)
          : null);

      if (!consulta?.status) {
        console.warn(
          "[DESPERTAR Webhook] Cobrança NetShop não confirmada na API; ignorado."
        );
        return NextResponse.json({
          recebido: true,
          nota: "Não confirmado na API NetShop",
        });
      }

      reconciliadoNetShop = true;
      statusVerificado = consulta.status.toUpperCase();
      transacaoId =
        consulta.provider?.transactionID || consulta.id || transacaoId;
      motivoFalha =
        consulta.failed_reason ||
        consulta.provider?.responseDesc ||
        motivoFalha;
    }

    const isSuccess = reconciliadoNetShop
      ? statusVerificado === "PAID" ||
        statusVerificado === "SUCCEEDED" ||
        statusVerificado === "SUCCESS" ||
        statusVerificado === "COMPLETED"
      : event === "payment.succeeded" ||
        event === "charge.succeeded" ||
        event === "charge.paid" ||
        statusVerificado === "PAID" ||
        statusVerificado === "SUCCEEDED" ||
        statusVerificado === "SUCCESS" ||
        statusVerificado === "COMPLETED";

    const isFailed = reconciliadoNetShop
      ? statusVerificado === "FAILED" ||
        statusVerificado === "CANCELLED" ||
        statusVerificado === "EXPIRED"
      : event === "payment.failed" ||
        event === "charge.failed" ||
        statusVerificado === "FAILED" ||
        statusVerificado === "CANCELLED" ||
        statusVerificado === "EXPIRED";

    if (isSuccess) {
      await confirmarPedidoNoFirestore(pedidoId, transacaoId);
      console.log(
        `[DESPERTAR Webhook] Pagamento confirmado para pedido: ${pedidoId}`
      );
    } else if (isFailed) {
      await recusarPedidoNoFirestore(pedidoId, motivoFalha);
      console.log(
        `[DESPERTAR Webhook] Pagamento recusado para pedido: ${pedidoId}`
      );
    }

    return NextResponse.json({ recebido: true, status: "processado" });
  } catch (err) {
    console.error("[DESPERTAR Webhook] Erro ao processar callback:", err);
    return NextResponse.json(
      { erro: "Erro interno no processamento." },
      { status: 500 }
    );
  }
}

export async function GET() {
  return NextResponse.json({
    status: "online",
    servico: "DESPERTAR Webhooks (ZumboPay + NetShop)",
    timestamp: new Date().toISOString(),
  });
}
