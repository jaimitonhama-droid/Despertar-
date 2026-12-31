import { NextRequest, NextResponse } from "next/server";
import { atualizarPedidoFirestore } from "@/lib/firestore-rest";
import {
  VALOR_PLANO_MT,
  MetodoPagamento,
  NetShopChargeResult,
  getZumboPayConfig,
  getNetShopConfig,
  extrairNumeroLocal,
  validarNumeroPorMetodo,
  consultarCobrancaNetShop,
  confirmarPedidoNoFirestore,
  recusarPedidoNoFirestore,
} from "@/lib/gateways";

interface IniciarPagamentoBody {
  pedidoId?: string;
  telefone?: string;
  valor?: number;
  metodo?: MetodoPagamento;
}

interface ZumboPayChargeResponse {
  id?: string;
  data?: {
    id?: string;
  };
  message?: string;
  error?: {
    message?: string;
  };
}

function traduzirErroNetShop(data: NetShopChargeResult): string {
  const motivo = data.failed_reason || data.detail || data.error || "";
  if (motivo === "method_disabled") {
    return "Este método de pagamento ainda não está ativo na carteira.";
  }
  if (motivo === "amount_below_minimum") {
    return `O valor mínimo para pagamento é ${VALOR_PLANO_MT} MT.`;
  }
  if (motivo === "invalid_msisdn") {
    return "Número de telemóvel inválido para esta operadora.";
  }
  return motivo || "Não foi possível enviar o pedido de PIN. Confirma o teu número.";
}

async function cobrarViaNetShop(
  pedidoId: string,
  localNum: string,
  metodoApi: "emola" | "mpesa"
): Promise<NextResponse> {
  const cfg = getNetShopConfig();
  const msisdn = `+258${localNum}`;
  const nomeMetodo = metodoApi === "emola" ? "e-Mola" : "M-Pesa";

  try {
    const netshopRes = await fetch(`${cfg.baseUrl}/charges`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.apiKey}`,
        "X-Wallet-ID": cfg.walletId,
        "Idempotency-Key": pedidoId,
      },
      body: JSON.stringify({
        amount: VALOR_PLANO_MT,
        currency: "MZN",
        method: metodoApi,
        msisdn,
        reference: pedidoId,
        metadata: {
          pedidoId,
          canal: metodoApi,
        },
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (netshopRes.status >= 500) {
      const msg =
        metodoApi === "emola"
          ? "O serviço e-Mola (NetShop) está temporariamente indisponível. Tenta novamente em minutos ou paga via M-Pesa."
          : "O serviço M-Pesa está temporariamente indisponível. Tenta novamente em minutos.";
      console.error(
        `[DESPERTAR] NetShop indisponível (HTTP ${netshopRes.status})`
      );
      return NextResponse.json({ sucesso: false, mensagem: msg }, { status: 502 });
    }

    const data = (await netshopRes
      .json()
      .catch(() => ({}))) as NetShopChargeResult;

    const status = data.status?.toLowerCase();

    if (!netshopRes.ok || status === "failed") {
      const msg = traduzirErroNetShop(data);
      await recusarPedidoNoFirestore(pedidoId, msg);
      return NextResponse.json({ sucesso: false, mensagem: msg }, { status: 400 });
    }

    const chargeId = data.id || `NETSHOP-${Date.now()}`;

    await atualizarPedidoFirestore(pedidoId, {
      metodo: nomeMetodo.toLowerCase(),
      gateway: "netshop",
      gatewayRef: chargeId,
      telefone: localNum,
      atualizadoEm: new Date().toISOString(),
    });

    // Se a carteira já respondeu pago no acto (ex: confirmação rápida), liberta já
    if (status === "paid") {
      const txId = data.provider?.transactionID || chargeId;
      await confirmarPedidoNoFirestore(pedidoId, txId);
      return NextResponse.json({
        sucesso: true,
        pago: true,
        mensagem: `Pagamento ${nomeMetodo} confirmado com sucesso!`,
        pedidoId,
        chargeId,
      });
    }

    await atualizarPedidoFirestore(pedidoId, {
      estado: "aguardando",
      atualizadoEm: new Date().toISOString(),
    });

    return NextResponse.json({
      sucesso: true,
      mensagem: `Pedido ${nomeMetodo} enviado com sucesso. Confirma o PIN no teu telemóvel.`,
      pedidoId,
      chargeId,
    });
  } catch (err: unknown) {
    const isTimeout =
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError");

    // Na NetShop, POST /charges pode aguardar o PIN no telefone antes de responder.
    // Se der timeout na ligação HTTP, verificamos por referência se a cobrança já foi criada.
    if (isTimeout) {
      const existente = await consultarCobrancaNetShop(pedidoId);
      if (existente?.id) {
        const st = existente.status?.toLowerCase();
        await atualizarPedidoFirestore(pedidoId, {
          metodo: nomeMetodo.toLowerCase(),
          gateway: "netshop",
          gatewayRef: existente.id,
          telefone: localNum,
          atualizadoEm: new Date().toISOString(),
        });

        if (st === "paid") {
          await confirmarPedidoNoFirestore(
            pedidoId,
            existente.provider?.transactionID || existente.id
          );
          return NextResponse.json({
            sucesso: true,
            pago: true,
            mensagem: `Pagamento ${nomeMetodo} confirmado com sucesso!`,
            pedidoId,
            chargeId: existente.id,
          });
        }

        if (st === "failed") {
          const motivo = traduzirErroNetShop(existente);
          await recusarPedidoNoFirestore(pedidoId, motivo);
          return NextResponse.json(
            { sucesso: false, mensagem: motivo },
            { status: 400 }
          );
        }

        return NextResponse.json({
          sucesso: true,
          mensagem: `Pedido ${nomeMetodo} enviado. Digita o teu PIN no telemóvel.`,
          pedidoId,
          chargeId: existente.id,
        });
      }
    }

    console.error("[DESPERTAR] Erro NetShop:", err);
    return NextResponse.json(
      {
        sucesso: false,
        mensagem: isTimeout
          ? `A rede ${nomeMetodo} demorou para responder. Tenta novamente.`
          : "Erro ao contactar a gateway de pagamento.",
      },
      { status: isTimeout ? 504 : 502 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as IniciarPagamentoBody;
    const { pedidoId, telefone, valor } = body;
    const metodo: MetodoPagamento = body.metodo === "e-mola" ? "e-mola" : "m-pesa";

    if (!pedidoId || !telefone || !valor) {
      return NextResponse.json(
        { sucesso: false, mensagem: "Dados incompletos." },
        { status: 400 }
      );
    }

    if (valor !== VALOR_PLANO_MT) {
      return NextResponse.json(
        { sucesso: false, mensagem: "Valor inválido." },
        { status: 400 }
      );
    }

    const localNum = extrairNumeroLocal(telefone);
    const erroNumero = validarNumeroPorMetodo(localNum, metodo);
    if (erroNumero) {
      return NextResponse.json(
        { sucesso: false, mensagem: erroNumero },
        { status: 400 }
      );
    }

    // e-Mola (86/87): processado diretamente via NetShop API
    if (metodo === "e-mola") {
      return cobrarViaNetShop(pedidoId, localNum, "emola");
    }

    // M-Pesa (84/85): ZumboPay principal com fallback automático para NetShop em caso de falha de rede/5xx
    const zumboCfg = getZumboPayConfig();
    const msisdn = `258${localNum}`;

    try {
      const zumboRes = await fetch("https://zumbopay.com/api/public/v1/charges", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${zumboCfg.apiKey}`,
          "X-Merchant-Id": zumboCfg.merchantId,
        },
        body: JSON.stringify({
          wallet_id: zumboCfg.walletId,
          amount: VALOR_PLANO_MT,
          msisdn,
          customer_name: "Cliente Despertar",
          source_id: pedidoId,
        }),
        signal: AbortSignal.timeout(15000),
      });

      const zumboData = (await zumboRes
        .json()
        .catch(() => ({}))) as ZumboPayChargeResponse;

      // Se a ZumboPay estiver fora do ar (5xx), recorre à NetShop M-Pesa automaticamente
      if (zumboRes.status >= 500) {
        console.warn("[DESPERTAR] ZumboPay 5xx; alternando para NetShop M-Pesa.");
        return cobrarViaNetShop(pedidoId, localNum, "mpesa");
      }

      if (!zumboRes.ok) {
        console.error("[DESPERTAR] Erro na resposta ZumboPay:", zumboRes.status);
        return NextResponse.json(
          {
            sucesso: false,
            mensagem:
              zumboData?.error?.message ||
              zumboData?.message ||
              "Não foi possível contactar o M-Pesa. Confirma o teu número Vodacom.",
          },
          { status: 400 }
        );
      }

      const chargeId =
        zumboData?.data?.id || zumboData?.id || `ZUMBO-${Date.now()}`;

      await atualizarPedidoFirestore(pedidoId, {
        estado: "aguardando",
        metodo: "m-pesa",
        gateway: "zumbopay",
        telefone: localNum,
        gatewayRef: chargeId,
        atualizadoEm: new Date().toISOString(),
      });

      return NextResponse.json({
        sucesso: true,
        mensagem:
          "Pedido M-Pesa enviado com sucesso. Confirma o PIN no teu telemóvel.",
        pedidoId,
        chargeId,
      });
    } catch (zumboErr) {
      console.warn(
        "[DESPERTAR] Falha de ligação na ZumboPay; usando NetShop como plano B:",
        zumboErr
      );
      return cobrarViaNetShop(pedidoId, localNum, "mpesa");
    }
  } catch (err: unknown) {
    console.error("[DESPERTAR] Erro no endpoint /api/pagamento/iniciar:", err);
    return NextResponse.json(
      {
        sucesso: false,
        mensagem:
          err instanceof Error
            ? err.message
            : "Erro ao processar com a gateway.",
      },
      { status: 500 }
    );
  }
}
