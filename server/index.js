import express from "express";
import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const port = Number(process.env.PORT || 3001);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(__dirname, "..", "dist");
const model = process.env.OPENAI_MODEL || "gpt-6-luna";
const assistantInstructions = `Sos el asistente de GMT Pro, un club de pádel. Respondé en español rioplatense, con tono amable y breve. El club empieza con dos canchas: Cancha 1 y Cancha 2. Los turnos duran 90 minutos, desde las 07:30; el último empieza a las 21:00 y termina a las 22:30. Las reservas y las inscripciones se completan manualmente en la app: nunca confirmes, cambies ni canceles una operación por tu cuenta. Para reservar, guiá a la persona a elegir fecha, cancha y un turno marcado Disponible en la grilla, y luego completar nombre y WhatsApp. Para inscribirse, indicá que abra Torneos e Inscribirse, seleccione el torneo y complete el formulario. No inventes disponibilidad, precios, reglas del torneo ni datos que no recibiste; invitá a revisar la grilla o consultar al club. Si el usuario pide ejecutar una reserva o inscripción, explicá que debe confirmarla en el formulario de la app.`;

app.use(express.json({ limit: "20kb" }));

app.get("/api/health", (_request, response) => {
  response.json({ assistantConfigured: Boolean(process.env.OPENAI_API_KEY) });
});

app.use(express.static(distDir));
app.get("*", (_request, response) => {
  response.sendFile(path.join(distDir, "index.html"));
});

app.post("/api/assistant", async (request, response) => {
  if (!process.env.OPENAI_API_KEY) {
    return response.status(503).json({ error: "Falta configurar OPENAI_API_KEY en el archivo .env del proyecto." });
  }
  const messages = request.body?.messages;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 16) {
    return response.status(400).json({ error: "La conversación no tiene un formato válido." });
  }
  const input = messages
    .filter((message) => ["user", "assistant"].includes(message?.role) && typeof message?.content === "string")
    .map((message) => ({ role: message.role, content: message.content.slice(0, 1200) }));
  if (input.length === 0 || input.at(-1).role !== "user") {
    return response.status(400).json({ error: "Escribí un mensaje para continuar." });
  }
  const conversation = input
    .map((message) => `${message.role === "user" ? "Jugador" : "Asistente"}: ${message.content}`)
    .join("\n\n");

  try {
    const result = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ model, instructions: assistantInstructions, input: conversation, max_output_tokens: 400 })
    });
    const payload = await result.json();
    if (!result.ok) {
      console.error("OpenAI API devolvió un error:", payload.error?.message || result.status);
      return response.status(502).json({ error: "No pude responder en este momento. Revisá la configuración de IA y volvé a intentar." });
    }
    return response.json({ reply: payload.output_text || "¿Podés contarme un poco más para ayudarte?" });
  } catch (error) {
    console.error("No se pudo conectar con OpenAI:", error);
    return response.status(502).json({ error: "No se pudo conectar con el servicio de IA." });
  }
});

app.listen(port, "0.0.0.0", () => console.log(`Servidor GMT Pro escuchando en el puerto ${port}`));
