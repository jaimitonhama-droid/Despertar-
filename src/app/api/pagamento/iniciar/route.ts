import { NextRequest, NextResponse } from "next/server";
import { atualizarPedidoFirestore } from "@/lib/firestore-rest";

const VALOR_PLANO_MT = 10;

interface IniciarPagamentoBody {
  pedidoId?: string;
  telefone?: string;
  valor?: number;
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

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as IniciarPagamentoBody;
    const { pedidoId, telefone, valor } = body;

    // Validações básicas (não exige conta/login)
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

    // Formata e valida o número Vodacom Moçambique (258 + 84/85 + 7 dígitos)
    const digitos = telefone.replace(/\D/g, "");
    const localNum =
      digitos.startsWith("258") && digitos.length === 12
        ? digitos.slice(3)
        : digitos;

    if (!/^(84|85)\d{7}$/.test(localNum)) {
      return NextResponse.json(
        {
          sucesso: false,
          mensagem:
            "Número inválido. Usa um número Vodacom M-Pesa iniciado por 84 ou 85 (9 dígitos).",
        },
        { status: 400 }
      );
    }

    const msisdn = `258${localNum}`;

    // Configurações ZumboPay
    const ZUMBOPAY_API_KEY =
      process.env.ZUMBOPAY_API_KEY ||
      process.env.GATEWAY_API_KEY ||
      "zk_live_bdd5003908038e3284f64baf535f1ead0f135363791822dd";

    const ZUMBOPAY_WALLET_ID =
      process.env.ZUMBOPAY_WALLET_ID ||
      "71ce5cbe-1131-4a8f-916a-34e8cc363de7";

    const ZUMBOPAY_MERCHANT_ID =
      process.env.ZUMBOPAY_MERCHANT_ID || "MCH_5303E8B8B7";

    // Dispara a cobrança via ZumboPay STK Push com timeout seguro
    const zumboRes = await fetch("https://zumbopay.com/api/public/v1/charges", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ZUMBOPAY_API_KEY}`,
        "X-Merchant-Id": ZUMBOPAY_MERCHANT_ID,
      },
      body: JSON.stringify({
        wallet_id: ZUMBOPAY_WALLET_ID,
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

    // Atualiza pedido no Firestore com a referência da cobrança
    const chargeId =
      zumboData?.data?.id || zumboData?.id || `ZUMBO-${Date.now()}`;
    await atualizarPedidoFirestore(pedidoId, {
      estado: "aguardando",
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
  } catch (err: unknown) {
    const isTimeout =
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError");
    console.error("[DESPERTAR] Erro no endpoint /api/pagamento/iniciar:", err);
    return NextResponse.json(
      {
        sucesso: false,
        mensagem: isTimeout
          ? "A rede M-Pesa demorou para responder. Tenta novamente."
          : err instanceof Error
            ? err.message
            : "Erro ao processar com a gateway.",
      },
      { status: isTimeout ? 504 : 500 }
    );
  }
}
