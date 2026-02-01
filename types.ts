
export enum MessageRole {
  USER = 'user',
  ASSISTANT = 'assistant',
  SYSTEM = 'system'
}

export interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
  timestamp: number;
  type: 'text' | 'image' | 'voice';
  status?: 'sending' | 'sent' | 'error';
}

export interface ChatState {
  messages: ChatMessage[];
  isTyping: boolean;
  isLive: boolean;
  isOpen: boolean;
}
