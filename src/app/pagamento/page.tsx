"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { CATEGORIAS } from "@/data/engine";
import { db } from "@/lib/firebase";
import { collection, addDoc, serverTimestamp } from "firebase/firestore";

const VALOR_PLANO_MT = 10;

function normalizarNumeroVodacom(raw: string): string {
  const apenasDigitos = raw.replace(/\D/g, "");
  if (apenasDigitos.startsWith("258") && apenasDigitos.length > 9) {
    return apenasDigitos.slice(3, 12);
  }
  return apenasDigitos.slice(0, 9);
}

export default function PagamentoPage() {
  const router = useRouter();
  const [categoriaId, setCategoriaId] = useState("");
  const [telefone, setTelefone] = useState("");
  const [focado, setFocado] = useState(false);
  const [estado, setEstado] = useState<"idle" | "processando" | "erro">("idle");
  const [erro, setErro] = useState("");
  const [segundos, setSegundos] = useState(594);

  useEffect(() => {
    try {
      localStorage.removeItem("despertar_telefone");
    } catch {
      // Ignora se localStorage estiver bloqueado
    }

    const id = sessionStorage.getItem("categoriaId");
    const completado = sessionStorage.getItem("completado");
    if (!id || !completado) {
      router.replace("/escolha");
      return;
    }

    queueMicrotask(() => {
      setCategoriaId(id);
    });

    const timer = setInterval(() => {
      setSegundos((prev) => (prev > 10 ? prev - 1 : 10));
    }, 1000);

    return () => clearInterval(timer);
  }, [router]);

  const catInfo = CATEGORIAS.find((c) => c.id === categoriaId);

  const formatarTempo = (totalSeg: number) => {
    const m = Math.floor(totalSeg / 60);
    const s = totalSeg % 60;
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  };

  const handlePagar = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (estado === "processando") return;

    const numeroLimpo = normalizarNumeroVodacom(telefone);
    if (!/^(84|85)\d{7}$/.test(numeroLimpo)) {
      setErro(
        "Insere um número M-Pesa válido da Vodacom (9 dígitos iniciados por 84 ou 85)."
      );
      return;
    }

    setErro("");
    setEstado("processando");

    try {
      const respostas = JSON.parse(sessionStorage.getItem("respostas") || "{}");

      try {
        localStorage.removeItem("despertar_telefone");
      } catch {
        // Ignora
      }

      const pedidoRef = await addDoc(collection(db, "pedidos"), {
        telefone: numeroLimpo,
        categoriaId,
        respostas,
        valor: VALOR_PLANO_MT,
        moeda: "MT",
        metodo: "m-pesa",
        estado: "aguardando",
        criadoEm: serverTimestamp(),
      });

      const res = await fetch("/api/pagamento/iniciar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pedidoId: pedidoRef.id,
          telefone: numeroLimpo,
          valor: VALOR_PLANO_MT,
          metodo: "m-pesa",
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.mensagem || "Erro ao conectar ao M-Pesa.");
      }

      sessionStorage.setItem("pedidoId", pedidoRef.id);
      localStorage.setItem("despertar_ultimo_pedido", pedidoRef.id);

      setTelefone("");
      router.push(`/verificando?pedido=${pedidoRef.id}`);
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "Erro inesperado ao conectar ao M-Pesa.";
      setErro(msg);
      setEstado("idle");
    }
  };

  if (!categoriaId) return null;

  return (
    <main
      style={{
        minHeight: "100dvh",
        background: "linear-gradient(135deg, #0A0F1E 0%, #101B32 100%)",
        fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
        color: "white",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "16px 20px 22px",
        boxSizing: "border-box",
      }}
    >
      {/* HEADER COMPACTO */}
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          paddingBottom: "12px",
          borderBottom: "1px solid rgba(255,255,255,0.06)",
        }}
      >
        <button
          type="button"
          onClick={() => router.back()}
          style={{
            background: "none",
            border: "none",
            color: "rgba(255,255,255,0.6)",
            fontSize: "20px",
            cursor: "pointer",
            padding: 0,
          }}
        >
          ←
        </button>
        <span
          style={{
            fontWeight: 800,
            color: "#F4C542",
            letterSpacing: "1.5px",
            fontSize: "14px",
          }}
        >
          DESPERTAR
        </span>
        <span
          style={{
            fontSize: "10px",
            color: "#F4C542",
            background: "rgba(244,197,66,0.1)",
            padding: "3px 8px",
            borderRadius: "100px",
            fontWeight: 700,
          }}
        >
          ⏳ {formatarTempo(segundos)}
        </span>
      </header>

      {/* BLOCO CENTRAL ULTRA-LIMPO (OPÇÃO 1) */}
      <div style={{ maxWidth: "390px", margin: "0 auto", width: "100%" }}>
        {/* CARD RESUMIDO: 1 TÍTULO + 3 BENEFÍCIOS CURTOS */}
        <div
          style={{
            background: "rgba(244,197,66,0.05)",
            border: "1px solid rgba(244,197,66,0.22)",
            borderRadius: "16px",
            padding: "16px",
            marginBottom: "14px",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: "12px",
            }}
          >
            <h2
              style={{
                fontSize: "15px",
                fontWeight: 800,
                margin: 0,
                lineHeight: 1.3,
                color: "white",
              }}
            >
              🔒 Plano de 7 Dias: {catInfo?.titulo}
            </h2>
            <span style={{ fontSize: "16px" }}>{catInfo?.emoji}</span>
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "8px",
            }}
          >
            {[
              "Diagnóstico das tuas 7 respostas",
              "Tarefas práticas (Dia 1 ao 7)",
              "Acesso imediato + envio p/ WhatsApp",
            ].map((item) => (
              <div
                key={item}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  fontSize: "12.5px",
                  color: "rgba(255,255,255,0.88)",
                }}
              >
                <span style={{ color: "#10B981", fontWeight: 900 }}>✓</span>
                <span>{item}</span>
              </div>
            ))}
          </div>
        </div>

        {/* FORMULÁRIO M-PESA LIMPO */}
        <form autoComplete="off" onSubmit={handlePagar}>
          <div
            style={{
              background: "rgba(255,255,255,0.03)",
              border: "1px solid rgba(255,255,255,0.08)",
              borderRadius: "16px",
              padding: "16px",
              marginBottom: "14px",
            }}
          >
            {/* LOGO M-PESA + PREÇO 10 MT */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: "14px",
              }}
            >
              <div
                style={{ display: "flex", alignItems: "center", gap: "10px" }}
              >
                <div
                  style={{
                    background: "#E60000",
                    borderRadius: "10px",
                    padding: "6px",
                    display: "flex",
                    boxShadow: "0 0 15px rgba(230,0,0,0.3)",
                  }}
                >
                  <Image
                    src="/mpesa.png"
                    alt="M-Pesa"
                    width={34}
                    height={34}
                    style={{ borderRadius: "6px" }}
                  />
                </div>
                <div>
                  <span
                    style={{
                      fontSize: "14px",
                      fontWeight: 800,
                      color: "white",
                      display: "block",
                    }}
                  >
                    M-Pesa
                  </span>
                  <span
                    style={{ fontSize: "10px", color: "rgba(255,255,255,0.5)" }}
                  >
                    Vodacom Moçambique
                  </span>
                </div>
              </div>
              <span
                style={{
                  fontSize: "24px",
                  fontWeight: 900,
                  color: "#F4C542",
                  lineHeight: 1,
                }}
              >
                {VALOR_PLANO_MT} MT
              </span>
            </div>

            {/* INPUT COM ESPAÇAMENTO LIMPO ENTRE +258 E NÚMERO */}
            <label
              htmlFor="mpesa_numero_sessao"
              style={{
                display: "block",
                fontSize: "11.5px",
                fontWeight: 700,
                color: "rgba(255,255,255,0.72)",
                marginBottom: "7px",
              }}
            >
              Número M-Pesa (Vodacom):
            </label>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                background: "rgba(255,255,255,0.06)",
                border: focado
                  ? "1.5px solid #E60000"
                  : "1.5px solid rgba(255,255,255,0.14)",
                borderRadius: "12px",
                padding: "0 12px 0 14px",
                transition: "border-color 0.15s",
              }}
            >
              <span
                style={{
                  fontSize: "14px",
                  fontWeight: 800,
                  color: "#E60000",
                  paddingRight: "12px",
                  marginRight: "12px",
                  borderRight: "1px solid rgba(255,255,255,0.14)",
                  lineHeight: "22px",
                  flexShrink: 0,
                }}
              >
                +258
              </span>

              <input
                id="mpesa_numero_sessao"
                name="mpesa_numero_sessao"
                type="tel"
                inputMode="numeric"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                data-lpignore="true"
                data-1p-ignore="true"
                value={telefone}
                onChange={(e) => {
                  setTelefone(normalizarNumeroVodacom(e.target.value));
                  if (erro) setErro("");
                }}
                onFocus={() => setFocado(true)}
                onBlur={() => setFocado(false)}
                placeholder="84XXXXXXX ou 85XXXXXXX"
                style={{
                  flex: 1,
                  minWidth: 0,
                  background: "transparent",
                  border: "none",
                  padding: "13px 0",
                  color: "white",
                  fontSize: "16px",
                  fontWeight: 700,
                  outline: "none",
                  fontFamily: "Inter, -apple-system, sans-serif",
                }}
              />

              {telefone.length > 0 && (
                <button
                  type="button"
                  aria-label="Limpar número"
                  onClick={() => setTelefone("")}
                  style={{
                    background: "rgba(255,255,255,0.12)",
                    border: "none",
                    borderRadius: "50%",
                    width: "22px",
                    height: "22px",
                    color: "rgba(255,255,255,0.75)",
                    fontSize: "12px",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: 0,
                    marginLeft: "8px",
                    flexShrink: 0,
                  }}
                >
                  ✕
                </button>
              )}
            </div>

            <p
              style={{
                fontSize: "10.5px",
                color: "rgba(255,255,255,0.48)",
                margin: "8px 0 0",
                textAlign: "center",
              }}
            >
              🔒 100% sigiloso e anónimo
            </p>
          </div>

          {/* MENSAGEM DE ERRO SE HOUVER */}
          {erro && (
            <div
              style={{
                marginBottom: "12px",
                padding: "10px 12px",
                background: "rgba(239,68,68,0.1)",
                border: "1px solid rgba(239,68,68,0.3)",
                borderRadius: "10px",
              }}
            >
              <p
                style={{
                  fontSize: "11.5px",
                  color: "#EF4444",
                  margin: 0,
                  textAlign: "center",
                }}
              >
                {erro}
              </p>
            </div>
          )}

          {/* BOTÃO PRINCIPAL */}
          <button
            type="submit"
            disabled={estado === "processando"}
            style={{
              width: "100%",
              padding: "16px",
              borderRadius: "14px",
              border: "none",
              fontWeight: 900,
              fontSize: "14px",
              letterSpacing: "0.5px",
              textTransform: "uppercase",
              cursor: estado === "processando" ? "not-allowed" : "pointer",
              background:
                estado === "processando"
                  ? "rgba(255,255,255,0.1)"
                  : "#E60000",
              color: "#FFFFFF",
              boxShadow:
                estado === "processando"
                  ? "none"
                  : "0 0 25px rgba(230,0,0,0.35)",
              transition: "all 0.15s",
            }}
          >
            {estado === "processando"
              ? "A contactar M-Pesa..."
              : `DESBLOQUEAR POR ${VALOR_PLANO_MT} MT →`}
          </button>
        </form>
      </div>

      {/* RODAPÉ MÍNIMO */}
      <footer style={{ textAlign: "center", paddingTop: "8px" }}>
        <p
          style={{
            fontSize: "10px",
            color: "rgba(255,255,255,0.3)",
            margin: 0,
          }}
        >
          🔒 Pagamento Seguro M-Pesa · Sem necessidade de cadastro
        </p>
      </footer>
    </main>
  );
}
