"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { CATEGORIAS, analisarRespostas } from "@/data/engine";

const NIVEL_RESUMO: Record<string, string> = {
  leve: "Padrão Leve detetado",
  moderado: "Padrão Moderado detetado",
  grave: "Padrão Forte detetado",
  severo: "Padrão Crítico detetado",
};
import { db } from "@/lib/firebase";
import { collection, addDoc, serverTimestamp } from "firebase/firestore";

const VALOR_PLANO_MT = 10;

type MetodoLocal = "m-pesa" | "e-mola";

const METODO_CONFIG: Record<
  MetodoLocal,
  {
    nome: string;
    operadora: string;
    cor: string;
    corEscura: string;
    sombra: string;
    placeholder: string;
    logoBg: string;
    logoSrc: string;
    erroPrefixo: string;
    regex: RegExp;
  }
> = {
  "m-pesa": {
    nome: "M-Pesa",
    operadora: "Vodacom",
    cor: "#E60000",
    corEscura: "#E60000",
    sombra: "0 0 25px rgba(230,0,0,0.35)",
    placeholder: "84XXXXXXX ou 85XXXXXXX",
    logoBg: "#E60000",
    logoSrc: "/mpesa.png",
    erroPrefixo:
      "Insere um número M-Pesa válido da Vodacom (9 dígitos iniciados por 84 ou 85).",
    regex: /^(84|85)\d{7}$/,
  },
  "e-mola": {
    nome: "e-Mola",
    operadora: "Movitel",
    cor: "#F97316",
    corEscura: "#EA580C",
    sombra: "0 0 25px rgba(249,115,22,0.35)",
    placeholder: "86XXXXXXX ou 87XXXXXXX",
    logoBg: "#FFFFFF",
    logoSrc: "/emola.png",
    erroPrefixo:
      "Insere um número e-Mola válido da Movitel (9 dígitos iniciados por 86 ou 87).",
    regex: /^(86|87)\d{7}$/,
  },
};

function normalizarNumeroLocal(raw: string): string {
  const apenasDigitos = raw.replace(/\D/g, "");
  if (apenasDigitos.startsWith("258") && apenasDigitos.length > 9) {
    return apenasDigitos.slice(3, 12);
  }
  return apenasDigitos.slice(0, 9);
}

export default function PagamentoPage() {
  const router = useRouter();
  const [categoriaId, setCategoriaId] = useState("");
  const [nivelDiagnostico, setNivelDiagnostico] = useState("");
  const [metodo, setMetodo] = useState<MetodoLocal>("m-pesa");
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

    let nivelCalculado = sessionStorage.getItem("nivelDiagnostico") || "";
    if (!nivelCalculado) {
      try {
        const resps = JSON.parse(sessionStorage.getItem("respostas") || "{}");
        if (Object.keys(resps).length > 0) {
          nivelCalculado = analisarRespostas(id, resps);
        }
      } catch {
        nivelCalculado = "";
      }
    }

    queueMicrotask(() => {
      setCategoriaId(id);
      setNivelDiagnostico(nivelCalculado);
    });

    const timer = setInterval(() => {
      setSegundos((prev) => (prev > 10 ? prev - 1 : 10));
    }, 1000);

    return () => clearInterval(timer);
  }, [router]);

  const catInfo = CATEGORIAS.find((c) => c.id === categoriaId);
  const cfg = METODO_CONFIG[metodo];

  const formatarTempo = (totalSeg: number) => {
    const m = Math.floor(totalSeg / 60);
    const s = totalSeg % 60;
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  };

  const handleInputTelefone = (raw: string) => {
    const num = normalizarNumeroLocal(raw);
    setTelefone(num);
    if (erro) setErro("");

    // Deteta automaticamente Vodacom (84/85) vs Movitel (86/87)
    if (num.startsWith("86") || num.startsWith("87")) {
      setMetodo("e-mola");
    } else if (num.startsWith("84") || num.startsWith("85")) {
      setMetodo("m-pesa");
    }
  };

  const handleSelecionarMetodo = (novoMetodo: MetodoLocal) => {
    setMetodo(novoMetodo);
    setErro("");
  };

  const handlePagar = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (estado === "processando") return;

    const numeroLimpo = normalizarNumeroLocal(telefone);
    if (!cfg.regex.test(numeroLimpo)) {
      setErro(cfg.erroPrefixo);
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
        metodo,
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
          metodo,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.mensagem || `Erro ao conectar ao ${cfg.nome}.`);
      }

      sessionStorage.setItem("pedidoId", pedidoRef.id);
      localStorage.setItem("despertar_ultimo_pedido", pedidoRef.id);
      setTelefone("");

      if (data.pago) {
        router.push(`/resultado?pedido=${pedidoRef.id}`);
        return;
      }

      router.push(`/verificando?pedido=${pedidoRef.id}&metodo=${metodo}`);
    } catch (err: unknown) {
      const rawMsg =
        err instanceof Error
          ? err.message
          : `Erro inesperado ao conectar ao ${cfg.nome}.`;
      const msg = /missing or insufficient permissions|permission-denied/i.test(
        rawMsg
      )
        ? "Bloqueio de permissão no Firebase (Firestore): ativa as regras das coleções 'pedidos' e 'resultados'."
        : rawMsg;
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
              marginBottom: nivelDiagnostico ? "6px" : "12px",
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

          {nivelDiagnostico && (
            <div style={{ marginBottom: "10px" }}>
              <span
                style={{
                  display: "inline-block",
                  fontSize: "10.5px",
                  fontWeight: 700,
                  color: "#F4C542",
                  background: "rgba(244,197,66,0.12)",
                  border: "1px solid rgba(244,197,66,0.25)",
                  borderRadius: "100px",
                  padding: "2px 9px",
                }}
              >
                ✓ Diagnóstico pronto ·{" "}
                {NIVEL_RESUMO[nivelDiagnostico] || "Plano personalizado"}
              </span>
            </div>
          )}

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

        {/* FORMULÁRIO DE PAGAMENTO (M-PESA OU E-MOLA) */}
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
            {/* SELETOR COMPACTO M-PESA / E-MOLA + PREÇO 10 MT */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "10px",
                marginBottom: "14px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  gap: "6px",
                  flex: 1,
                }}
              >
                {(["m-pesa", "e-mola"] as MetodoLocal[]).map((idMetodo) => {
                  const item = METODO_CONFIG[idMetodo];
                  const ativo = metodo === idMetodo;
                  return (
                    <button
                      key={idMetodo}
                      type="button"
                      onClick={() => handleSelecionarMetodo(idMetodo)}
                      style={{
                        flex: 1,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "7px",
                        padding: "8px 10px",
                        borderRadius: "12px",
                        border: ativo
                          ? `1.5px solid ${item.cor}`
                          : "1.5px solid rgba(255,255,255,0.08)",
                        background: ativo
                          ? `${item.cor}22`
                          : "rgba(255,255,255,0.03)",
                        color: ativo ? "white" : "rgba(255,255,255,0.55)",
                        cursor: "pointer",
                        transition: "all 0.15s",
                      }}
                    >
                      <span
                        style={{
                          width: "24px",
                          height: "24px",
                          borderRadius: "6px",
                          background: item.logoBg,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          padding: "2px",
                          flexShrink: 0,
                        }}
                      >
                        <Image
                          src={item.logoSrc}
                          alt={item.nome}
                          width={20}
                          height={20}
                          style={{
                            borderRadius: "4px",
                            objectFit: "contain",
                          }}
                        />
                      </span>
                      <span style={{ fontSize: "12.5px", fontWeight: 800 }}>
                        {item.nome}
                      </span>
                    </button>
                  );
                })}
              </div>

              <span
                style={{
                  fontSize: "22px",
                  fontWeight: 900,
                  color: "#F4C542",
                  lineHeight: 1,
                  flexShrink: 0,
                }}
              >
                {VALOR_PLANO_MT} MT
              </span>
            </div>

            {/* INPUT DO NÚMERO COM ESPAÇAMENTO LIMPO */}
            <label
              htmlFor="pagamento_numero_sessao"
              style={{
                display: "block",
                fontSize: "11.5px",
                fontWeight: 700,
                color: "rgba(255,255,255,0.72)",
                marginBottom: "7px",
              }}
            >
              Número {cfg.nome} ({cfg.operadora}):
            </label>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                background: "rgba(255,255,255,0.06)",
                border: focado
                  ? `1.5px solid ${cfg.cor}`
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
                  color: cfg.cor,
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
                id="pagamento_numero_sessao"
                name="pagamento_numero_sessao"
                type="tel"
                inputMode="numeric"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                data-lpignore="true"
                data-1p-ignore="true"
                value={telefone}
                onChange={(e) => handleInputTelefone(e.target.value)}
                onFocus={() => setFocado(true)}
                onBlur={() => setFocado(false)}
                placeholder={cfg.placeholder}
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
                  : cfg.corEscura,
              color: "#FFFFFF",
              boxShadow: estado === "processando" ? "none" : cfg.sombra,
              transition: "all 0.15s",
            }}
          >
            {estado === "processando"
              ? `A contactar ${cfg.nome}...`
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
          🔒 M-Pesa e e-Mola · Sem necessidade de cadastro
        </p>
      </footer>
    </main>
  );
}
