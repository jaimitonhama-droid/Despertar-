"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Categoria, Pergunta } from "@/types";
import { analisarRespostas } from "@/data/engine";

const ETAPAS_DIAGNOSTICO = [
  "A analisar as tuas 7 respostas...",
  "A identificar o nível do teu padrão...",
  "A preparar o teu plano de 7 dias...",
];

const PROGRESSO_ETAPAS = [33, 68, 95, 100];

export default function QuestionarioPage() {
  const router = useRouter();
  const [categoria, setCategoria] = useState<Categoria | null>(null);
  const [perguntaActual, setPerguntaActual] = useState(1);
  const [respostas, setRespostas] = useState<Record<number, string>>({});
  const [respostaSelecionada, setRespostaSelecionada] = useState<string | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [animating, setAnimating] = useState(false);
  const [processandoDiagnostico, setProcessandoDiagnostico] = useState(false);
  const [etapaDiagnostico, setEtapaDiagnostico] = useState(0);

  useEffect(() => {
    const categoriaId = sessionStorage.getItem("categoriaId");
    if (!categoriaId) {
      router.replace("/escolha");
      return;
    }

    const respostasGuardadas = sessionStorage.getItem("respostas");
    const perguntaGuardada = sessionStorage.getItem("perguntaActual");
    let resObj: Record<number, string> = {};
    try {
      resObj = respostasGuardadas ? JSON.parse(respostasGuardadas) : {};
    } catch {
      resObj = {};
    }
    const pergRaw = perguntaGuardada ? parseInt(perguntaGuardada, 10) : 1;

    import(`@/data/${categoriaId}.json`)
      .then((mod) => {
        const cat = mod.default as Categoria;
        const pergSegura = Number.isNaN(pergRaw)
          ? 1
          : Math.min(Math.max(1, pergRaw), cat.perguntas.length);

        setRespostas(resObj);
        setPerguntaActual(pergSegura);
        setCategoria(cat);
        setRespostaSelecionada(resObj[pergSegura] || null);
        setLoading(false);
      })
      .catch(() => router.replace("/escolha"));
  }, [router]);

  useEffect(() => {
    if (!processandoDiagnostico) return;

    router.prefetch("/pagamento");

    const t1 = setTimeout(() => setEtapaDiagnostico(1), 950);
    const t2 = setTimeout(() => setEtapaDiagnostico(2), 1950);
    const t3 = setTimeout(() => setEtapaDiagnostico(3), 2850);
    const tRedirect = setTimeout(() => router.push("/pagamento"), 3350);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      clearTimeout(tRedirect);
    };
  }, [processandoDiagnostico, router]);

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
          gap: "14px",
        }}
      >
        <span style={{ fontSize: "40px" }}>🌅</span>
        <p
          style={{
            color: "rgba(255,255,255,0.4)",
            fontSize: "13px",
            fontFamily: "Inter, sans-serif",
          }}
        >
          A carregar...
        </p>
      </div>
    );
  }

  const total = categoria.perguntas.length;
  const progresso = Math.round((perguntaActual / total) * 100);
  const pergunta: Pergunta = categoria.perguntas[perguntaActual - 1];

  const handleSelecionar = (opcaoId: string) => {
    setRespostaSelecionada(opcaoId);
    const novas = { ...respostas, [perguntaActual]: opcaoId };
    setRespostas(novas);
    sessionStorage.setItem("respostas", JSON.stringify(novas));
  };

  const handleContinuar = () => {
    if (!respostaSelecionada) return;
    setAnimating(true);
    setTimeout(() => {
      if (perguntaActual < total) {
        const prox = perguntaActual + 1;
        setPerguntaActual(prox);
        sessionStorage.setItem("perguntaActual", prox.toString());
        setRespostaSelecionada(respostas[prox] || null);
      } else {
        const nivel = analisarRespostas(categoria.id, respostas);
        sessionStorage.setItem("completado", "true");
        sessionStorage.setItem("nivelDiagnostico", nivel);
        setEtapaDiagnostico(0);
        setProcessandoDiagnostico(true);
      }
      setAnimating(false);
    }, 250);
  };

  const handleVoltar = () => {
    if (processandoDiagnostico) {
      setProcessandoDiagnostico(false);
      return;
    }
    if (perguntaActual === 1) router.push("/escolha");
    else {
      const ant = perguntaActual - 1;
      setPerguntaActual(ant);
      sessionStorage.setItem("perguntaActual", ant.toString());
      setRespostaSelecionada(respostas[ant] || null);
    }
  };

  if (processandoDiagnostico) {
    const concluido = etapaDiagnostico >= 3;
    const percentual =
      PROGRESSO_ETAPAS[
        Math.min(etapaDiagnostico, PROGRESSO_ETAPAS.length - 1)
      ];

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
        <header
          style={{
            padding: "16px 20px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderBottom: "1px solid rgba(255,255,255,0.06)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <span style={{ fontSize: "18px" }}>🌅</span>
            <span
              style={{
                fontWeight: 800,
                color: "#F4C542",
                fontSize: "14px",
                letterSpacing: "1.5px",
              }}
            >
              DESPERTAR
            </span>
          </div>
          <span style={{ fontSize: "12px", color: "rgba(255,255,255,0.5)" }}>
            {categoria.emoji} {categoria.titulo}
          </span>
        </header>

        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "24px 18px",
          }}
        >
          <div
            style={{
              maxWidth: "380px",
              width: "100%",
              background: "rgba(255,255,255,0.04)",
              border: concluido
                ? "1px solid rgba(16,185,129,0.35)"
                : "1px solid rgba(244,197,66,0.22)",
              borderRadius: "20px",
              padding: "28px 22px",
              textAlign: "center",
              transition: "border-color 0.3s",
            }}
          >
            {/* INDICADOR ANIMADO */}
            <div
              style={{
                width: "60px",
                height: "60px",
                margin: "0 auto 18px",
                position: "relative",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {concluido ? (
                <div
                  style={{
                    width: "60px",
                    height: "60px",
                    borderRadius: "50%",
                    background: "rgba(16,185,129,0.16)",
                    border: "2px solid #10B981",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: "26px",
                    color: "#10B981",
                    fontWeight: 900,
                    boxShadow: "0 0 24px rgba(16,185,129,0.35)",
                  }}
                >
                  ✓
                </div>
              ) : (
                <>
                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      borderRadius: "50%",
                      border: "3px solid rgba(244,197,66,0.16)",
                      borderTopColor: "#F4C542",
                      animation: "despertarSpin 0.9s linear infinite",
                    }}
                  />
                  <span style={{ fontSize: "24px" }}>{categoria.emoji}</span>
                </>
              )}
            </div>

            <h1
              style={{
                fontSize: "19px",
                fontWeight: 900,
                margin: "0 0 6px",
                color: concluido ? "#10B981" : "white",
                transition: "color 0.25s",
              }}
            >
              {concluido
                ? "Diagnóstico pronto!"
                : "A processar o teu diagnóstico..."}
            </h1>

            <p
              style={{
                fontSize: "12.5px",
                color: "rgba(255,255,255,0.55)",
                margin: "0 0 18px",
              }}
            >
              {concluido
                ? "A abrir o teu plano personalizado..."
                : "Com base nas tuas 7 respostas"}
            </p>

            {/* BARRA DE PROGRESSO */}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: "11px",
                marginBottom: "6px",
              }}
            >
              <span style={{ color: "rgba(255,255,255,0.5)" }}>Progresso</span>
              <span
                style={{
                  color: concluido ? "#10B981" : "#F4C542",
                  fontWeight: 800,
                }}
              >
                {percentual}%
              </span>
            </div>
            <div
              style={{
                height: "6px",
                background: "rgba(255,255,255,0.08)",
                borderRadius: "100px",
                overflow: "hidden",
                marginBottom: "20px",
              }}
            >
              <div
                style={{
                  height: "100%",
                  width: `${percentual}%`,
                  background: concluido ? "#10B981" : "#F4C542",
                  borderRadius: "100px",
                  transition: "width 0.55s cubic-bezier(0.4,0,0.2,1), background 0.25s",
                  boxShadow: concluido
                    ? "0 0 12px rgba(16,185,129,0.5)"
                    : "0 0 12px rgba(244,197,66,0.45)",
                }}
              />
            </div>

            {/* LISTA DE 3 ETAPAS LIMPAS */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "10px",
                textAlign: "left",
                background: "rgba(0,0,0,0.22)",
                borderRadius: "14px",
                padding: "14px",
              }}
            >
              {ETAPAS_DIAGNOSTICO.map((texto, idx) => {
                const feita = etapaDiagnostico > idx;
                const atual = etapaDiagnostico === idx;
                return (
                  <div
                    key={texto}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                      fontSize: "12.5px",
                      color: feita
                        ? "#10B981"
                        : atual
                          ? "white"
                          : "rgba(255,255,255,0.35)",
                      fontWeight: atual || feita ? 600 : 400,
                      transition: "color 0.25s",
                    }}
                  >
                    <span
                      style={{
                        width: "18px",
                        height: "18px",
                        borderRadius: "50%",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: "11px",
                        fontWeight: 900,
                        flexShrink: 0,
                        background: feita
                          ? "rgba(16,185,129,0.18)"
                          : atual
                            ? "rgba(244,197,66,0.2)"
                            : "rgba(255,255,255,0.06)",
                        color: feita
                          ? "#10B981"
                          : atual
                            ? "#F4C542"
                            : "rgba(255,255,255,0.3)",
                      }}
                    >
                      {feita ? "✓" : atual ? "•" : idx + 1}
                    </span>
                    <span>{texto}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main
      style={{
        minHeight: "100dvh",
        background: "linear-gradient(135deg, #0A0F1E 0%, #101B32 100%)",
        fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
        color: "white",
        display: "flex",
        flexDirection: "column",
        paddingBottom: "env(safe-area-inset-bottom, 20px)",
      }}
    >
      {/* HEADER */}
      <header
        style={{
          padding: "16px 20px 0",
          display: "flex",
          alignItems: "center",
          gap: "10px",
          position: "sticky",
          top: 0,
          background: "rgba(10,15,30,0.92)",
          backdropFilter: "blur(12px)",
          WebkitBackdropFilter: "blur(12px)",
          zIndex: 50,
        }}
      >
        <button
          onClick={handleVoltar}
          style={{
            background: "none",
            border: "none",
            color: "rgba(255,255,255,0.6)",
            fontSize: "22px",
            cursor: "pointer",
            padding: "4px 8px 4px 0",
            display: "flex",
            alignItems: "center",
          }}
        >
          ←
        </button>
        <span style={{ fontSize: "18px" }}>🌅</span>
        <span
          style={{
            fontWeight: 800,
            color: "#F4C542",
            fontSize: "14px",
            letterSpacing: "1.5px",
          }}
        >
          DESPERTAR
        </span>
        <span
          style={{
            marginLeft: "auto",
            fontSize: "12px",
            color: "rgba(255,255,255,0.5)",
            fontWeight: 500,
          }}
        >
          {categoria.emoji} {categoria.titulo}
        </span>
      </header>

      {/* BARRA DE PROGRESSO */}
      <div style={{ padding: "16px 20px 0" }}>
        <div style={{ maxWidth: "440px", margin: "0 auto" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              marginBottom: "8px",
            }}
          >
            <span
              style={{
                fontSize: "12px",
                color: "rgba(255,255,255,0.5)",
                fontWeight: 500,
              }}
            >
              Pergunta {perguntaActual} de {total}
            </span>
            <span
              style={{ fontSize: "12px", color: "#F4C542", fontWeight: 700 }}
            >
              {progresso}%
            </span>
          </div>
          {/* Barra */}
          <div
            style={{
              height: "5px",
              background: "rgba(255,255,255,0.1)",
              borderRadius: "100px",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                height: "100%",
                width: `${progresso}%`,
                background: "#F4C542",
                borderRadius: "100px",
                transition: "width 0.4s cubic-bezier(0.4,0,0.2,1)",
                boxShadow: "0 0 10px rgba(244,197,66,0.5)",
              }}
            />
          </div>
        </div>
      </div>

      {/* CONTEÚDO */}
      <div
        style={{
          flex: 1,
          maxWidth: "440px",
          margin: "0 auto",
          padding: "24px 16px 32px",
          width: "100%",
          boxSizing: "border-box",
          opacity: animating ? 0 : 1,
          transition: "opacity 0.2s",
        }}
      >
        {/* PERGUNTA */}
        <div
          style={{
            background: "rgba(255,255,255,0.05)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "18px",
            padding: "20px 18px",
            marginBottom: "18px",
          }}
        >
          <p
            style={{
              fontSize: "16px",
              fontWeight: 700,
              lineHeight: 1.5,
              color: "rgba(255,255,255,0.95)",
              margin: 0,
            }}
          >
            {pergunta.pergunta}
          </p>
        </div>

        {/* OPÇÕES */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "10px",
            marginBottom: "24px",
          }}
        >
          {pergunta.opcoes.map((opcao) => {
            const sel = respostaSelecionada === opcao.id;
            return (
              <button
                key={opcao.id}
                onClick={() => handleSelecionar(opcao.id)}
                style={{
                  width: "100%",
                  textAlign: "left",
                  padding: "15px 16px",
                  borderRadius: "14px",
                  border: sel
                    ? "2px solid #F4C542"
                    : "1.5px solid rgba(255,255,255,0.08)",
                  background: sel
                    ? "rgba(244,197,66,0.12)"
                    : "rgba(255,255,255,0.03)",
                  color: "white",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "12px",
                  transition: "all 0.15s",
                  boxSizing: "border-box",
                  minHeight: "54px",
                }}
              >
                {/* Indicador */}
                <div
                  style={{
                    width: "20px",
                    height: "20px",
                    borderRadius: "50%",
                    border: sel
                      ? "2px solid #F4C542"
                      : "2px solid rgba(255,255,255,0.25)",
                    background: sel ? "#F4C542" : "transparent",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                    transition: "all 0.15s",
                  }}
                >
                  {sel && (
                    <span
                      style={{
                        color: "#0A0F1E",
                        fontSize: "11px",
                        fontWeight: 900,
                      }}
                    >
                      ✓
                    </span>
                  )}
                </div>
                <span
                  style={{
                    fontSize: "14px",
                    lineHeight: 1.45,
                    fontWeight: sel ? 600 : 400,
                    color: "rgba(255,255,255,0.9)",
                  }}
                >
                  {opcao.texto}
                </span>
              </button>
            );
          })}
        </div>

        {/* BOTÃO CONTINUAR */}
        <button
          onClick={handleContinuar}
          disabled={!respostaSelecionada}
          style={{
            width: "100%",
            padding: "16px",
            borderRadius: "14px",
            border: "none",
            fontWeight: 800,
            fontSize: "14px",
            letterSpacing: "0.5px",
            textTransform: "uppercase",
            cursor: respostaSelecionada ? "pointer" : "not-allowed",
            background: respostaSelecionada
              ? "#F4C542"
              : "rgba(255,255,255,0.08)",
            color: respostaSelecionada ? "#0A0F1E" : "rgba(255,255,255,0.3)",
            boxShadow: respostaSelecionada
              ? "0 0 25px rgba(244,197,66,0.25)"
              : "none",
            transition: "all 0.2s",
          }}
        >
          {perguntaActual === total ? "Ver Meu Resultado →" : "Continuar →"}
        </button>
      </div>
    </main>
  );
}
