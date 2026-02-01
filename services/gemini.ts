
import { GoogleGenAI, GenerateContentResponse, Chat } from "@google/genai";
import { MessageRole } from "../types";

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY || '' });

export class GeminiService {
  private chatSession: Chat | null = null;

  constructor() {
    this.chatSession = ai.chats.create({
      model: 'gemini-3-flash-preview',
      config: {
        systemInstruction: "You are a helpful, witty, and concise AI assistant integrated into a modern chat app. You provide smart answers, code snippets if requested, and helpful suggestions. Keep your tone professional but friendly.",
      },
    });
  }

  async *sendMessageStream(message: string) {
    if (!this.chatSession) throw new Error("Chat session not initialized");

    const responseStream = await this.chatSession.sendMessageStream({ message });
    for await (const chunk of responseStream) {
      const c = chunk as GenerateContentResponse;
      yield c.text;
    }
  }

  async generateImageEdit(prompt: string, base64Image: string, mimeType: string) {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-image',
      contents: {
        parts: [
          { inlineData: { data: base64Image, mimeType } },
          { text: prompt }
        ],
      },
    });
    
    for (const part of response.candidates?.[0]?.content?.parts || []) {
      if (part.inlineData) {
        return `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
      }
    }
    return null;
  }
}

export const geminiService = new GeminiService();
