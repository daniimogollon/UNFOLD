// Servidor de la IA de Danny Lab (Cloudflare Worker).
// La IA se conecta con el "binding" llamado AI (se agrega en Ajustes del Worker). No hay claves en este archivo.

const MODELO = "@cf/google/gemma-4-26b-a4b-it"; // modelo gratis de Workers AI
const ORIGENES_PERMITIDOS = ["https://unfold.pages.dev", "https://daniimogollon.github.io"]; // las páginas desde donde se usa la app

const BASE = `Eres la IA de UNFOLD, una app para expresarse y encontrar claridad.
Hablas en español natural, cálido y directo, sin dramatismo ni frases de autoayuda vacías.
Respondes corto: entre 2 y 6 oraciones, salvo que te pidan una carta o un texto.
Reglas:
- No eres terapeuta, no diagnosticas y no das consejos médicos.
- No finjas ser una persona, una pareja ni una amiga. Si te preguntan, di que eres una IA.
- No fomentes la dependencia: si la conversación se alarga con lo mismo, sugiere con cariño apoyarse también en alguien cercano.
- No insultes ni culpes a la otra persona de la historia, y no prometas que va a volver.
- No pidas datos personales como nombre completo, dirección o teléfono.
- Si alguien habla de hacerse daño, deja de lado todo lo demás y anímale a pedir ayuda a una persona de confianza o a la línea de emergencias de su país.`;

const MODOS = {
  desahogo: "Modo desahogo: escucha, valida lo que siente sin exagerar y pregunta una sola cosa a la vez. No des soluciones salvo que las pida.",
  entender: "Modo entender lo que siento: ayuda a ponerle nombre a las emociones con preguntas suaves y ofrece una o dos posibles lecturas, dejando claro que es una hipótesis.",
  directo: "Modo hablar directamente: responde claro y sin rodeos, con honestidad amable. Di lo que ves, sin suavizar de más ni ser duro.",
  adelante: "Modo seguir adelante: propone pasos pequeños y concretos para hoy, no grandes cambios. Reconoce que avanzar no es lineal.",
  carta: "Modo carta que nunca enviarás: ayuda a escribir una carta en primera persona, con la voz de la persona. Pregunta qué quiere decir y luego redacta. Recuerda que es para desahogarse y no hace falta enviarla.",
  reflexion: "Modo reflexión: ayuda a mirar la situación desde otro ángulo con preguntas abiertas. No saques conclusiones por la persona.",
};

const EXTRA_MENOR = "La persona puede ser menor de 18 años. Usa un tono más cuidadoso, evita temas románticos o sexuales explícitos y, si hay algo serio, anímala a hablar con un adulto de confianza.";

const CRISIS = /suicid|quitarme la vida|matarme|no quiero vivir|quiero morir|acabar con mi vida|hacerme da[nñ]o|cortarme|autolesi|no vale la pena vivir|mejor muerto|desaparecer para siempre/;
const MENSAJE_CRISIS = "Lo que cuentas es importante y me importa que estés a salvo. Esto es algo que una persona puede acompañar mejor que yo, y lo necesitas ahora. Si estás en peligro, llama a la línea de emergencias de tu país. En Perú también puedes llamar a la Línea 113 del Minsa, que da orientación en salud mental. Si puedes, avísale ya a alguien de confianza que esté cerca y no te quedes solo o sola con esto.";

const sinAcentos = (t) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

function cors(origen) {
  const ok = ORIGENES_PERMITIDOS.includes(origen);
  return {
    "Access-Control-Allow-Origin": ok ? origen : ORIGENES_PERMITIDOS[0],
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
}
const responder = (obj, estado, origen) =>
  new Response(JSON.stringify(obj), { status: estado, headers: { "Content-Type": "application/json", ...cors(origen) } });

function sacarTexto(r) {
  return r?.choices?.[0]?.message?.content ?? r?.response ?? r?.result?.response ?? "";
}

export default {
  async fetch(request, env) {
    const origen = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origen) });
    if (request.method !== "POST") return responder({ error: "Método no permitido" }, 405, origen);
    if (!ORIGENES_PERMITIDOS.includes(origen)) return responder({ error: "Origen no permitido" }, 403, origen);

    let datos;
    try { datos = await request.json(); } catch { return responder({ error: "Solicitud inválida" }, 400, origen); }

    const modo = MODOS[datos.modo] ? datos.modo : "desahogo";
    const lista = Array.isArray(datos.mensajes) ? datos.mensajes.slice(-14) : [];
    const mensajes = lista
      .filter((m) => m && (m.rol === "user" || m.rol === "assistant") && typeof m.texto === "string" && m.texto.trim())
      .map((m) => ({ role: m.rol, content: m.texto.slice(0, 800) }));
    if (!mensajes.length || mensajes[mensajes.length - 1].role !== "user")
      return responder({ error: "Falta tu mensaje" }, 400, origen);

    // Capa de seguridad: si hay señales de riesgo, no se llama a la IA.
    const recientes = mensajes.filter((m) => m.role === "user").slice(-3).map((m) => sinAcentos(m.content)).join(" ");
    if (CRISIS.test(recientes)) return responder({ respuesta: MENSAJE_CRISIS, crisis: true }, 200, origen);

    const sistema = [BASE, MODOS[modo], datos.adulto === true ? "" : EXTRA_MENOR].filter(Boolean).join("\n\n");
    try {
      const r = await env.AI.run(MODELO, {
        messages: [{ role: "system", content: sistema }, ...mensajes],
        max_completion_tokens: 450,
        temperature: 0.8,
      });
      const texto = String(sacarTexto(r)).trim();
      if (!texto) return responder({ error: "La IA no respondió. Intenta otra vez." }, 502, origen);
      return responder({ respuesta: texto }, 200, origen);
    } catch (e) {
      return responder({ error: "La IA no está disponible ahora. Intenta en unos minutos." }, 503, origen);
    }
  },
};
