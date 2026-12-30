import {
  atualizarPedidoFirestore,
  criarResultadoFirestore,
} from "@/lib/firestore-rest";

export const VALOR_PLANO_MT = 10;

export type MetodoPagamento = "m-pesa" | "e-mola";

export interface NetShopChargeResult {
  id?: string;
  status?: string; // "paid" | "pending" | "failed"
  amount?: number;
  currency?: string;
  method?: string;
  reference?: string;
  failed_reason?: string | null;
  detail?: string;
  error?: string;
  provider?: {
    transactionID?: string;
    thirdPartyReference?: string;
    responseCode?: string;
    responseDesc?: string;
  };
}

export function getZumboPayConfig() {
  return {
    apiKey:
      process.env.ZUMBOPAY_API_KEY ||
      process.env.GATEWAY_API_KEY ||
      "zk_live_bdd5003908038e3284f64baf535f1ead0f135363791822dd",
    walletId:
      process.env.ZUMBOPAY_WALLET_ID ||
      "71ce5cbe-1131-4a8f-916a-34e8cc363de7",
    merchantId: process.env.ZUMBOPAY_MERCHANT_ID || "MCH_5303E8B8B7",
    webhookSecret:
      process.env.ZUMBOPAY_WEBHOOK_SECRET ||
      process.env.GATEWAY_WEBHOOK_SECRET ||
      "whsec_a8de5d399b8f536754b5a2399fab43dfccca21dfd2671d0f",
  };
}

export function getNetShopConfig() {
  return {
    baseUrl: "https://www.netshop.co.mz/api/v1",
    apiKey:
      process.env.NETSHOP_API_KEY ||
      "ns_live_sk_a3fnwGh6_r3imtvTWgBKgQsYBQGCVWkQtKNmrBMyjTdwzWCga",
    walletId: process.env.NETSHOP_WALLET_ID || "320378",
    webhookSecret: process.env.NETSHOP_WEBHOOK_SECRET || "",
  };
}

export function extrairNumeroLocal(telefone: string): string {
  const digitos = telefone.replace(/\D/g, "");
  if (digitos.startsWith("258") && digitos.length === 12) {
    return digitos.slice(3);
  }
  return digitos;
}

export function validarNumeroPorMetodo(
  localNum: string,
  metodo: MetodoPagamento
): string | null {
  if (metodo === "e-mola") {
    if (!/^(86|87)\d{7}$/.test(localNum)) {
      return "Número inválido. Usa um número Movitel e-Mola iniciado por 86 ou 87 (9 dígitos).";
    }
    return null;
  }

  if (!/^(84|85)\d{7}$/.test(localNum)) {
    return "Número inválido. Usa um número Vodacom M-Pesa iniciado por 84 ou 85 (9 dígitos).";
  }
  return null;
}

export async function consultarCobrancaNetShop(
  chargeIdOrRef: string
): Promise<NetShopChargeResult | null> {
  const cfg = getNetShopConfig();
  try {
    const res = await fetch(
      `${cfg.baseUrl}/charges/${encodeURIComponent(chargeIdOrRef)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${cfg.apiKey}`,
          "X-Wallet-ID": cfg.walletId,
        },
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!res.ok) return null;
    return (await res.json()) as NetShopChargeResult;
  } catch (err) {
    console.error("[NetShop] Erro ao consultar cobrança:", err);
    return null;
  }
}

export async function confirmarPedidoNoFirestore(
  pedidoId: string,
  transacaoId: string
): Promise<void> {
  const agora = new Date().toISOString();
  await atualizarPedidoFirestore(pedidoId, {
    estado: "confirmado",
    transacaoId,
    confirmadoEm: agora,
    atualizadoEm: agora,
  });

  await criarResultadoFirestore(pedidoId, {
    pedidoId,
    diasConcluidos: [],
    geradoEm: agora,
  });
}

export async function recusarPedidoNoFirestore(
  pedidoId: string,
  motivo: string
): Promise<void> {
  await atualizarPedidoFirestore(pedidoId, {
    estado: "recusado",
    motivoRecusa: motivo,
    atualizadoEm: new Date().toISOString(),
  });
}
