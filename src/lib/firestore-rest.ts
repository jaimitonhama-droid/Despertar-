// Helper para ler e atualizar Firestore via REST API oficial do Google
// Funciona 100% no servidor sem precisar de Service Account / chaves privadas

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "carla-v5";
const API_KEY =
  process.env.FIREBASE_API_KEY || "AIzaSyBq22BlwDCEO7fDqbEmFMbXznKqQF2BV14";
const BASE_URL = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

export type FirestoreValue =
  | { nullValue: null }
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

function toFirestoreValue(value: unknown): FirestoreValue {
  if (value === null || value === undefined) {
    return { nullValue: null };
  }
  if (typeof value === "string") {
    return { stringValue: value };
  }
  if (typeof value === "number") {
    return Number.isInteger(value)
      ? { integerValue: value.toString() }
      : { doubleValue: value };
  }
  if (typeof value === "boolean") {
    return { booleanValue: value };
  }
  if (Array.isArray(value)) {
    return {
      arrayValue: {
        values: value.map((item) => toFirestoreValue(item)),
      },
    };
  }
  if (typeof value === "object") {
    return {
      mapValue: {
        fields: toFirestoreFields(value as Record<string, unknown>),
      },
    };
  }
  return { stringValue: String(value) };
}

function fromFirestoreValue(val: FirestoreValue | undefined): unknown {
  if (!val || "nullValue" in val) return null;
  if ("stringValue" in val) return val.stringValue;
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("booleanValue" in val) return val.booleanValue;
  if ("timestampValue" in val) return val.timestampValue;
  if ("arrayValue" in val) {
    return (val.arrayValue.values || []).map((v) => fromFirestoreValue(v));
  }
  if ("mapValue" in val) {
    return fromFirestoreFields(val.mapValue.fields || {});
  }
  return null;
}

function toFirestoreFields(
  obj: Record<string, unknown>
): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [key, value] of Object.entries(obj)) {
    fields[key] = toFirestoreValue(value);
  }
  return fields;
}

function fromFirestoreFields(
  fields: Record<string, FirestoreValue>
): Record<string, unknown> {
  const obj: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(fields)) {
    obj[key] = fromFirestoreValue(val);
  }
  return obj;
}

export async function getPedidoFirestore(
  pedidoId: string
): Promise<Record<string, unknown> | null> {
  try {
    const url = `${BASE_URL}/pedidos/${encodeURIComponent(pedidoId)}?key=${encodeURIComponent(API_KEY)}`;
    const res = await fetch(url, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) return null;
    const doc = (await res.json()) as {
      fields?: Record<string, FirestoreValue>;
    };
    if (!doc.fields) return null;
    return fromFirestoreFields(doc.fields);
  } catch (err) {
    console.error(`[Firestore REST] Erro ao ler pedido ${pedidoId}:`, err);
    return null;
  }
}

async function patchFirestoreDoc(
  collectionName: string,
  docId: string,
  campos: Record<string, unknown>,
  queryExtras: string[] = []
): Promise<boolean> {
  try {
    const fields = toFirestoreFields(campos);
    const params = [`key=${encodeURIComponent(API_KEY)}`, ...queryExtras].join("&");
    const url = `${BASE_URL}/${collectionName}/${encodeURIComponent(docId)}?${params}`;

    const res = await fetch(url, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fields }),
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      const err = await res.text();
      console.warn(
        `[Firestore REST] Aviso ao gravar ${collectionName}/${docId}:`,
        err
      );
    }
    return res.ok;
  } catch (err) {
    console.error(
      `[Firestore REST] Erro ao gravar ${collectionName}/${docId}:`,
      err
    );
    return false;
  }
}

export async function atualizarPedidoFirestore(
  pedidoId: string,
  campos: Record<string, unknown>
): Promise<boolean> {
  const updateMask = Object.keys(campos).map(
    (k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`
  );
  return patchFirestoreDoc("pedidos", pedidoId, campos, updateMask);
}

export async function criarResultadoFirestore(
  pedidoId: string,
  dados: Record<string, unknown>
): Promise<boolean> {
  // Só cria se ainda não existir, preservando os dias concluídos se o webhook reenviar
  return patchFirestoreDoc("resultados", pedidoId, dados, [
    "currentDocument.exists=false",
  ]);
}
