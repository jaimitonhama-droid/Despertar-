import { NextRequest, NextResponse } from "next/server";
import { getPedidoFirestore } from "@/lib/firestore-rest";
import {
  consultarCobrancaNetShop,
  confirmarPedidoNoFirestore,
  recusarPedidoNoFirestore,
} from "@/lib/gateways";

export async function GET(req: NextRequest) {
  const pedidoId = req.nextUrl.searchParams.get("pedido");
  if (!pedidoId) {
    return NextResponse.json(
      { erro: "Parâmetro pedido em falta." },
      { status: 400 }
    );
  }

  const pedido = await getPedidoFirestore(pedidoId);
  if (!pedido) {
    return NextResponse.json(
      { erro: "Pedido não encontrado." },
      { status: 404 }
    );
  }

  const estadoAtual = String(pedido.estado || "aguardando");
  if (
    estadoAtual === "confirmado" ||
    estadoAtual === "recusado" ||
    estadoAtual === "expirado"
  ) {
    return NextResponse.json({ estado: estadoAtual });
  }

  // Reconciliação em tempo real com a NetShop (e-Mola ou fallback M-Pesa)
  if (pedido.gateway === "netshop" || pedido.metodo === "e-mola") {
    const refConsulta = String(pedido.gatewayRef || pedidoId);
    const charge = await consultarCobrancaNetShop(refConsulta);

    if (charge) {
      const st = charge.status?.toLowerCase();
      if (st === "paid") {
        const txId =
          charge.provider?.transactionID || charge.id || `TX-${Date.now()}`;
        await confirmarPedidoNoFirestore(pedidoId, txId);
        return NextResponse.json({ estado: "confirmado" });
      }
      if (st === "failed") {
        const motivo =
          charge.failed_reason ||
          charge.provider?.responseDesc ||
          "Transação cancelada ou recusada.";
        await recusarPedidoNoFirestore(pedidoId, motivo);
        return NextResponse.json({ estado: "recusado", motivo });
      }
    }
  }

  return NextResponse.json({ estado: estadoAtual });
}
