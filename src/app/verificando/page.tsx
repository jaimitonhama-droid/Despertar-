"use client";

import { useEffect, useState, useCallback, useRef, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import { db } from "@/lib/firebase";
import { doc, onSnapshot } from "firebase/firestore";
import { EstadoPagamento } from "@/types";

const TEMPO_LIMITE_SEGUNDOS = 120;

function VerificandoConteudo() {
  const router = useRouter();
  const params = useSearchParams();
  const pedidoId = params.get("pedido");
  const metodoParam = params.get("metodo") === "e-mola" ? "e-mola" : "m-pesa";

  const [metodo, setMetodo] = useState<"m-pesa" | "e-mola">(metodoParam);
  const [estado, setEstado] = useState<EstadoPagamento>("aguardando");
  const [segundos, setSegundos] = useState(0);
  const [erroConexao, setErroConexao] = useState(false);
  const redirecionouRef = useRef(false);

  const nomeMetodo = metodo === "e-mola" ? "e-Mola" : "M-Pesa";
  const operadora = metodo === "e-mola" ? "Movitel" : "Vodacom";
  const corMarca = metodo === "e-mola" ? "#F97316" : "#E60000";

  const handleEstado = useCallback(
    (novoEstado: EstadoPagamento) => {
      setEstado(novoEstado);
      if (novoEstado === "confirmado" && !redirecionouRef.current) {
        redirecionouRef.current = true;
        setTimeout(() => router.replace(`/resultado?pedido=${pedidoId}`), 900);
      }
    },
    [router, pedidoId]
  );

  useEffect(() => {
    try {
      localStorage.removeItem("despertar_telefone");
    } catch {
      // Ignora
    }

    if (!pedidoId) {
      router.replace("/escolha");
      return;
    }

    const unsub = onSnapshot(
      doc(db, "pedidos", pedidoId),
      (snap) => {
        setErroConexao(false);
        if (snap.exists()) {
          const data = snap.data();
          if (data.categoriaId) {
            sessionStorage.setItem("categoriaId", data.categoriaId);
            sessionStorage.setItem("completado", "true");
          }
          if (data.metodo === "e-mola" || data.metodo === "m-pesa") {
            setMetodo(data.metodo);
          }
          handleEstado(data.estado as EstadoPagamento);
        }
      },
      () => {
        setErroConexao(true);
      }
    );

    // Reconciliação periódica com a API (útil sobretudo para e-Mola NetShop)
    const poll = setInterval(async () => {
      if (redirecionouRef.current) return;
      try {
        const res = await fetch(
          `/api/pagamento/estado?pedido=${encodeURIComponent(pedidoId)}`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const json = (await res.json()) as { estado?: EstadoPagamento };
        if (json.estado) {
          handleEstado(json.estado);
        }
      } catch {
        // Continua à escuta no ciclo seguinte
      }
    }, 4000);

    const interval = setInterval(() => {
      setSegundos((s) => {
        const proximo = s + 1;
        if (proximo >= TEMPO_LIMITE_SEGUNDOS) {
          setEstado((atual) =>
            atual === "aguardando" || atual === "processando"
              ? "expirado"
              : atual
          );
        }
        return proximo;
      });
    }, 1000);

    return () => {
      unsub();
      clearInterval(poll);
      clearInterval(interval);
    };
  }, [pedidoId, router, handleEstado]);

  const mensagens: Record<
    EstadoPagamento,
    { titulo: string; desc: string; cor: string }
  > = {
    aguardando: {
      titulo: `Confirmação enviada para o ${nomeMetodo}`,
      desc: `Um pedido de 10 MT foi enviado para o teu número ${operadora}. Digita o teu PIN do ${nomeMetodo} no ecrã para desbloquear.`,
      cor: corMarca,
    },
    processando: {
      titulo: `A validar com o ${nomeMetodo}...`,
      desc: "Estamos a aguardar a confirmação da rede. Não feches esta página.",
      cor: "#F4C542",
    },
    confirmado: {
      titulo: "Pagamento Confirmado!",
      desc: "Recebemos o teu pagamento de 10 MT com sucesso. A abrir o teu plano...",
      cor: "#10B981",
    },
    recusado: {
      titulo: "Pagamento Cancelado",
      desc: `A transação ${nomeMetodo} foi cancelada ou o PIN foi incorreto. Podes tentar novamente sem perder as tuas respostas.`,
      cor: "#EF4444",
    },
    expirado: {
      titulo: "Tempo Limite Atingido",
      desc: "Não recebemos a resposta a tempo. Se já digitaste o PIN, aguarda mais alguns segundos ou clica abaixo para tentar novamente.",
      cor: "#94A3B8",
    },
  };

  const info = mensagens[estado];

  return (
    <main
      style={{
        minHeight: "100dvh",
        background: "linear-gradient(135deg, #0A0F1E 0%, #101B32 100%)",
        fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
        color: "white",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* HEADER */}
      <header
        style={{
          padding: "16px 20px",
          display: "flex",
          alignItems: "center",
          gap: "10px",
          borderBottom: "1px solid rgba(255,255,255,0.06)",
        }}
      >
        <span style={{ fontSize: "20px" }}>🌅</span>
        <span
          style={{
            fontWeight: 800,
            color: "#F4C542",
            letterSpacing: "2px",
            fontSize: "16px",
          }}
        >
          DESPERTAR
        </span>
      </header>

      <div
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px 16px",
        }}
      >
        <div style={{ maxWidth: "400px", width: "100%", textAlign: "center" }}>
          {/* LOGO M-PESA OU E-MOLA */}
          <div
            style={{
              display: "inline-block",
              background: metodo === "e-mola" ? "#FFFFFF" : "#E60000",
              borderRadius: "20px",
              padding: "10px",
              boxShadow:
                metodo === "e-mola"
                  ? "0 0 30px rgba(249,115,22,0.35)"
                  : "0 0 30px rgba(230,0,0,0.35)",
              marginBottom: "20px",
            }}
          >
            <Image
              src={metodo === "e-mola" ? "/emola.png" : "/mpesa.png"}
              alt={nomeMetodo}
              width={72}
              height={72}
              style={{
                borderRadius: "12px",
                display: "block",
                objectFit: "contain",
              }}
              priority
            />
          </div>

          <h1
            style={{
              fontSize: "20px",
              fontWeight: 900,
              marginBottom: "10px",
              lineHeight: 1.3,
            }}
          >
            {info.titulo}
          </h1>

          <p
            style={{
              fontSize: "13px",
              color: "rgba(255,255,255,0.65)",
              lineHeight: 1.6,
              marginBottom: "24px",
            }}
          >
            {info.desc}
          </p>

          {/* STATUS BOX */}
          <div
            style={{
              background: "rgba(255,255,255,0.04)",
              border: "1px solid rgba(255,255,255,0.08)",
              borderRadius: "16px",
              padding: "14px 18px",
              marginBottom: "20px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <div
                style={{
                  width: "10px",
                  height: "10px",
                  borderRadius: "50%",
                  background: info.cor,
                  boxShadow: `0 0 10px ${info.cor}`,
                }}
              />
              <span
                style={{
                  fontSize: "13px",
                  fontWeight: 700,
                  color: info.cor,
                  textTransform: "capitalize",
                }}
              >
                {estado === "aguardando" ? "Aguardando PIN..." : estado}
              </span>
            </div>
            <span style={{ fontSize: "12px", color: "rgba(255,255,255,0.4)" }}>
              {segundos}s
            </span>
          </div>

          {erroConexao && (
            <p
              style={{
                fontSize: "11px",
                color: "#F4C542",
                marginBottom: "14px",
              }}
            >
              Ligação instável. A tentar reconectar automaticamente...
            </p>
          )}

          {/* INSTRUÇÕES DO CELULAR */}
          {(estado === "aguardando" || estado === "processando") && (
            <div
              style={{
                background:
                  metodo === "e-mola"
                    ? "rgba(249,115,22,0.07)"
                    : "rgba(230,0,0,0.06)",
                border:
                  metodo === "e-mola"
                    ? "1px solid rgba(249,115,22,0.25)"
                    : "1px solid rgba(230,0,0,0.2)",
                borderRadius: "16px",
                padding: "16px",
                textAlign: "left",
              }}
            >
              <p
                style={{
                  fontSize: "11px",
                  color: corMarca,
                  fontWeight: 800,
                  letterSpacing: "1px",
                  textTransform: "uppercase",
                  marginBottom: "8px",
                }}
              >
                Passos no seu celular:
              </p>
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "6px",
                  fontSize: "12px",
                  color: "rgba(255,255,255,0.85)",
                }}
              >
                <div>1. Olhe para a tela do seu celular {operadora}.</div>
                <div>2. Aceite o pedido de 10 MT do {nomeMetodo}.</div>
                <div>3. Digite o seu código PIN do {nomeMetodo}.</div>
              </div>
            </div>
          )}

          {(estado === "recusado" || estado === "expirado") && (
            <button
              onClick={() => router.push("/pagamento")}
              style={{
                width: "100%",
                padding: "16px",
                borderRadius: "14px",
                border: "none",
                background: corMarca,
                color: "#FFFFFF",
                fontWeight: 800,
                fontSize: "14px",
                textTransform: "uppercase",
                letterSpacing: "0.5px",
                cursor: "pointer",
                boxShadow:
                  metodo === "e-mola"
                    ? "0 0 25px rgba(249,115,22,0.35)"
                    : "0 0 25px rgba(230,0,0,0.35)",
              }}
            >
              Tentar Novamente
            </button>
          )}
        </div>
      </div>
    </main>
  );
}

export default function VerificandoPage() {
  return (
    <Suspense
      fallback={
        <div
          style={{
            minHeight: "100dvh",
            background: "#0A0F1E",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <span style={{ fontSize: "36px" }}>🌅</span>
        </div>
      }
    >
      <VerificandoConteudo />
    </Suspense>
  );
}
