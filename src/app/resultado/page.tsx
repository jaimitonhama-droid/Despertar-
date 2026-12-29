"use client";

import { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { db } from "@/lib/firebase";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { Categoria, DiaPlano } from "@/types";
import { analisarRespostas, getNivelTexto, CATEGORIAS } from "@/data/engine";

function copiarTextoSeguro(texto: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard
      .writeText(texto)
      .then(() => true)
      .catch(() => fallbackCopy(texto));
  }
  return Promise.resolve(fallbackCopy(texto));
}

function fallbackCopy(texto: string): boolean {
  try {
    const textarea = document.createElement("textarea");
    textarea.value = texto;
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function ResultadoConteudo() {
  const router = useRouter();
  const params = useSearchParams();
  const pedidoIdParam = params.get("pedido");
  const [pedidoId, setPedidoId] = useState<string | null>(pedidoIdParam);
  const [categoria, setCategoria] = useState<Categoria | null>(null);
  const [nivel, setNivel] = useState("moderado");
  const [diasConcluidos, setDiasConcluidos] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    let ativo = true;

    async function carregar() {
      try {
        localStorage.removeItem("despertar_telefone");
      } catch {
        // Ignora
      }

      const id =
        pedidoIdParam || localStorage.getItem("despertar_ultimo_pedido");
      if (!id) {
        router.replace("/escolha");
        return;
      }

      try {
        const pedidoSnap = await getDoc(doc(db, "pedidos", id));
        if (!pedidoSnap.exists()) {
          router.replace("/escolha");
          return;
        }

        const pedido = pedidoSnap.data();

        if (
          pedido.estado !== "confirmado" &&
          pedido.gatewayRef?.startsWith("DEV-") !== true
        ) {
          router.replace(`/verificando?pedido=${id}`);
          return;
        }

        const mod = await import(`@/data/${pedido.categoriaId}.json`);
        const n = analisarRespostas(pedido.categoriaId, pedido.respostas);
        const resultadoSnap = await getDoc(doc(db, "resultados", id));

        let diasSalvos: number[] = [];
        if (resultadoSnap.exists()) {
          diasSalvos = resultadoSnap.data().diasConcluidos || [];
        } else {
          const salvos = localStorage.getItem(`despertar_dias_${id}`);
          if (salvos) {
            try {
              diasSalvos = JSON.parse(salvos);
            } catch {
              diasSalvos = [];
            }
          }
        }

        if (!ativo) return;
        setPedidoId(id);
        setCategoria(mod.default as Categoria);
        setNivel(n);
        setDiasConcluidos(diasSalvos);
        setLoading(false);
      } catch (err) {
        console.error(err);
        if (ativo) router.replace("/escolha");
      }
    }

    carregar();
    return () => {
      ativo = false;
    };
  }, [pedidoIdParam, router]);

  const toggleDia = async (dia: number) => {
    const novos = diasConcluidos.includes(dia)
      ? diasConcluidos.filter((d) => d !== dia)
      : [...diasConcluidos, dia];
    setDiasConcluidos(novos);

    if (pedidoId) {
      localStorage.setItem(`despertar_dias_${pedidoId}`, JSON.stringify(novos));
      try {
        await setDoc(
          doc(db, "resultados", pedidoId),
          {
            pedidoId,
            diasConcluidos: novos,
          },
          { merge: true }
        );
      } catch {
        // Mantém offline sem quebrar
      }
    }
  };

  const montarMensagemCompleta = (): string => {
    if (!categoria) return "";
    const catInfo = CATEGORIAS.find((c) => c.id === categoria.id);
    return [
      `🌅 MENSAGEM DO TEU DESPERTAR`,
      `Foco: ${catInfo?.emoji || ""} ${categoria.titulo}`,
      `━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
      ``,
      `Olá. Analisámos as tuas 7 respostas com atenção. Aqui está o teu plano prático de 7 dias:`,
      ``,
      `📊 DIAGNÓSTICO DO TEU HÁBITO:`,
      categoria.plano.analise_intro,
      ``,
      getNivelTexto(nivel),
      ``,
      `━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
      `📅 O TEU PLANO DE 7 DIAS:`,
      `━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
      ``,
      ...categoria.plano.dias.flatMap((dia) => [
        `▶️ ${dia.titulo.toUpperCase()}`,
        `🎯 Objectivo: ${dia.objetivo}`,
        `💡 Como fazer: ${dia.explicacao}`,
        `⚡ Tarefa do dia: ${dia.tarefa}`,
        `🛡️ Desafio de autocontrolo: ${dia.desafio}`,
        `🌙 Reflexão da noite: ${dia.reflexao}`,
        `───────────────────────────`,
        ``,
      ]),
      `💬 PALAVRA FINAL:`,
      `"${categoria.plano.mensagem_final}"`,
      ``,
      `🌅 DESPERTAR — Tudo que precisas já está na tua mente.`,
    ].join("\n");
  };

  const copiarMensagem = async () => {
    const texto = montarMensagemCompleta();
    if (!texto) return;
    const ok = await copiarTextoSeguro(texto);
    if (ok) {
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    }
  };

  const abrirNoWhatsApp = () => {
    const texto = montarMensagemCompleta();
    if (!texto) return;
    window.open(
      `https://wa.me/?text=${encodeURIComponent(texto)}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  if (loading || !categoria) {
    return (
      <div
        style={{
          minHeight: "100dvh",
          background: "#0A0F1E",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "column",
          gap: "12px",
        }}
      >
        <span style={{ fontSize: "40px" }}>🌅</span>
        <p
          style={{
            color: "rgba(255,255,255,0.45)",
            fontSize: "13px",
            fontFamily: "Inter, sans-serif",
          }}
        >
          A carregar a tua mensagem...
        </p>
      </div>
    );
  }

  const catInfo = CATEGORIAS.find((c) => c.id === categoria.id);

  return (
    <main
      style={{
        minHeight: "100dvh",
        background: "linear-gradient(135deg, #0A0F1E 0%, #101B32 100%)",
        fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
        color: "white",
        paddingBottom: "env(safe-area-inset-bottom, 36px)",
      }}
    >
      {/* HEADER */}
      <header
        style={{
          padding: "16px 20px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          borderBottom: "1px solid rgba(255,255,255,0.06)",
          position: "sticky",
          top: 0,
          background: "rgba(10,15,30,0.92)",
          backdropFilter: "blur(12px)",
          WebkitBackdropFilter: "blur(12px)",
          zIndex: 50,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <span style={{ fontSize: "18px" }}>🌅</span>
          <span
            style={{
              fontWeight: 800,
              color: "#F4C542",
              letterSpacing: "1.5px",
              fontSize: "15px",
            }}
          >
            DESPERTAR
          </span>
        </div>
        <span
          style={{
            fontSize: "11px",
            color: "#10B981",
            fontWeight: 700,
            display: "flex",
            alignItems: "center",
            gap: "5px",
          }}
        >
          <span
            style={{
              width: "6px",
              height: "6px",
              borderRadius: "50%",
              background: "#10B981",
            }}
          />
          Desbloqueado
        </span>
      </header>

      <div
        style={{
          maxWidth: "440px",
          margin: "0 auto",
          padding: "20px 16px 40px",
          boxSizing: "border-box",
        }}
      >
        {/* CABEÇALHO DA MENSAGEM */}
        <div
          style={{
            background: "rgba(255,255,255,0.04)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "18px",
            padding: "18px 16px",
            marginBottom: "18px",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              marginBottom: "8px",
            }}
          >
            <span style={{ fontSize: "26px" }}>{catInfo?.emoji}</span>
            <div>
              <p
                style={{
                  fontSize: "10px",
                  color: "#F4C542",
                  textTransform: "uppercase",
                  letterSpacing: "1px",
                  fontWeight: 800,
                  margin: 0,
                }}
              >
                A Tua Mensagem Pessoal
              </p>
              <h1 style={{ fontSize: "16px", fontWeight: 800, margin: "2px 0 0" }}>
                {categoria.plano.titulo}
              </h1>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "12px" }}>
            <button
              onClick={copiarMensagem}
              style={{
                width: "100%",
                padding: "13px",
                borderRadius: "12px",
                border: "none",
                background: copiado ? "#10B981" : "#F4C542",
                color: "#0A0F1E",
                fontWeight: 800,
                fontSize: "12px",
                letterSpacing: "0.5px",
                textTransform: "uppercase",
                cursor: "pointer",
                transition: "all 0.2s",
                boxShadow: "0 0 20px rgba(244,197,66,0.25)",
              }}
            >
              {copiado
                ? "✓ Mensagem Copiada!"
                : "📋 Copiar Mensagem para WhatsApp"}
            </button>

            <button
              onClick={abrirNoWhatsApp}
              style={{
                width: "100%",
                padding: "11px",
                borderRadius: "12px",
                border: "1px solid rgba(37, 211, 102, 0.35)",
                background: "rgba(37, 211, 102, 0.1)",
                color: "#4ADE80",
                fontWeight: 700,
                fontSize: "12px",
                cursor: "pointer",
              }}
            >
              📲 Guardar no meu WhatsApp
            </button>
          </div>
        </div>

        {/* DIAGNÓSTICO */}
        <div
          style={{
            background: "rgba(244,197,66,0.04)",
            border: "1px solid rgba(244,197,66,0.15)",
            borderRadius: "18px",
            padding: "16px 14px",
            marginBottom: "18px",
          }}
        >
          <p
            style={{
              fontSize: "11px",
              color: "#F4C542",
              fontWeight: 800,
              letterSpacing: "1px",
              textTransform: "uppercase",
              margin: 0,
            }}
          >
            💬 Diagnóstico do teu padrão
          </p>
          <p
            style={{
              fontSize: "13px",
              lineHeight: 1.6,
              color: "rgba(255,255,255,0.85)",
              margin: "8px 0 12px",
            }}
          >
            {categoria.plano.analise_intro}
          </p>
          <div
            style={{
              background: "rgba(0,0,0,0.3)",
              borderRadius: "10px",
              padding: "10px 12px",
              borderLeft: "3px solid #F4C542",
            }}
          >
            <p
              style={{
                fontSize: "12px",
                color: "rgba(255,255,255,0.75)",
                lineHeight: 1.5,
                margin: 0,
              }}
            >
              {getNivelTexto(nivel)}
            </p>
          </div>
        </div>

        {/* PROGRESSO INTERATIVO DOS 7 DIAS */}
        <div style={{ marginBottom: "16px" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "8px",
            }}
          >
            <h2 style={{ fontSize: "14px", fontWeight: 800, margin: 0 }}>
              🗓️ O Teu Plano de 7 Dias
            </h2>
            <span
              style={{ fontSize: "11px", color: "#F4C542", fontWeight: 700 }}
            >
              {diasConcluidos.length} de 7 concluídos
            </span>
          </div>

          <div
            style={{
              height: "4px",
              background: "rgba(255,255,255,0.08)",
              borderRadius: "100px",
              overflow: "hidden",
              marginBottom: "16px",
            }}
          >
            <div
              style={{
                height: "100%",
                width: `${(diasConcluidos.length / 7) * 100}%`,
                background: "#10B981",
                transition: "width 0.3s",
              }}
            />
          </div>

          {/* LISTA DOS 7 DIAS */}
          <div
            style={{ display: "flex", flexDirection: "column", gap: "10px" }}
          >
            {categoria.plano.dias.map((dia: DiaPlano) => {
              const feito = diasConcluidos.includes(dia.dia);
              return (
                <div
                  key={dia.dia}
                  style={{
                    background: feito
                      ? "rgba(16,185,129,0.06)"
                      : "rgba(255,255,255,0.04)",
                    border: feito
                      ? "1.5px solid rgba(16,185,129,0.35)"
                      : "1.5px solid rgba(255,255,255,0.07)",
                    borderRadius: "16px",
                    padding: "14px",
                    transition: "all 0.2s",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      marginBottom: "8px",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                      }}
                    >
                      <div
                        style={{
                          width: "22px",
                          height: "22px",
                          borderRadius: "50%",
                          background: feito
                            ? "#10B981"
                            : "rgba(244,197,66,0.15)",
                          color: feito ? "#0A0F1E" : "#F4C542",
                          fontSize: "11px",
                          fontWeight: 900,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        {feito ? "✓" : dia.dia}
                      </div>
                      <h3
                        style={{
                          fontSize: "13px",
                          fontWeight: 700,
                          color: feito ? "#10B981" : "white",
                          margin: 0,
                        }}
                      >
                        {dia.titulo}
                      </h3>
                    </div>

                    <button
                      onClick={() => toggleDia(dia.dia)}
                      style={{
                        padding: "5px 12px",
                        borderRadius: "100px",
                        border: "none",
                        background: feito
                          ? "#10B981"
                          : "rgba(255,255,255,0.08)",
                        color: feito ? "#0A0F1E" : "rgba(255,255,255,0.6)",
                        fontSize: "10px",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      {feito ? "Feito ✓" : "Concluir"}
                    </button>
                  </div>

                  <p
                    style={{
                      fontSize: "12px",
                      color: "rgba(255,255,255,0.6)",
                      lineHeight: 1.5,
                      margin: "0 0 10px",
                    }}
                  >
                    {dia.explicacao}
                  </p>

                  <div
                    style={{
                      background: "rgba(0,0,0,0.25)",
                      borderRadius: "10px",
                      padding: "10px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "5px",
                      fontSize: "11px",
                    }}
                  >
                    <div>
                      <span style={{ color: "#F4C542", fontWeight: 700 }}>
                        ⚡ Tarefa:{" "}
                      </span>
                      <span style={{ color: "rgba(255,255,255,0.85)" }}>
                        {dia.tarefa}
                      </span>
                    </div>
                    <div>
                      <span style={{ color: "#38BDF8", fontWeight: 700 }}>
                        🛡️ Desafio:{" "}
                      </span>
                      <span style={{ color: "rgba(255,255,255,0.85)" }}>
                        {dia.desafio}
                      </span>
                    </div>
                    <div>
                      <span style={{ color: "#A855F7", fontWeight: 700 }}>
                        🌙 Reflexão:{" "}
                      </span>
                      <span
                        style={{
                          color: "rgba(255,255,255,0.7)",
                          fontStyle: "italic",
                        }}
                      >
                        {dia.reflexao}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* MENSAGEM FINAL */}
        <div
          style={{
            background: "rgba(244,197,66,0.06)",
            border: "1px solid rgba(244,197,66,0.2)",
            borderRadius: "16px",
            padding: "18px 14px",
            textAlign: "center",
            marginBottom: "18px",
          }}
        >
          <span
            style={{ fontSize: "28px", display: "block", marginBottom: "6px" }}
          >
            🌅
          </span>
          <p
            style={{
              fontSize: "13px",
              fontStyle: "italic",
              color: "rgba(255,255,255,0.9)",
              lineHeight: 1.6,
              margin: 0,
            }}
          >
            &quot;{categoria.plano.mensagem_final}&quot;
          </p>
        </div>

        {/* BOTÃO COPIAR FINAL */}
        <button
          onClick={copiarMensagem}
          style={{
            width: "100%",
            padding: "16px",
            borderRadius: "14px",
            border: "none",
            background: "#F4C542",
            color: "#0A0F1E",
            fontWeight: 800,
            fontSize: "13px",
            letterSpacing: "0.5px",
            textTransform: "uppercase",
            cursor: "pointer",
            boxShadow: "0 0 25px rgba(244,197,66,0.3)",
            marginBottom: "12px",
          }}
        >
          {copiado ? "✓ Mensagem Copiada!" : "📋 Copiar Toda a Mensagem"}
        </button>

        <button
          onClick={() => router.push("/escolha")}
          style={{
            width: "100%",
            padding: "12px",
            borderRadius: "12px",
            border: "1px solid rgba(255,255,255,0.1)",
            background: "transparent",
            color: "rgba(255,255,255,0.55)",
            fontWeight: 600,
            fontSize: "12px",
            cursor: "pointer",
          }}
        >
          ← Superar outro hábito
        </button>
      </div>
    </main>
  );
}

export default function ResultadoPage() {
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
      <ResultadoConteudo />
    </Suspense>
  );
}
