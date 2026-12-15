import { useEffect, useState } from 'react';
import { MessageSquare, Send, X } from 'lucide-react';
import type { LanguageCode, OrderMessage } from '@carto/shared';
import { apiRequest } from '../api';

interface OrderChatDrawerProps {
  orderId: string | null;
  token: string;
  lang: LanguageCode;
  currentUserId: string;
  driverName?: string | null;
  liveMessages: OrderMessage[];
  onClose: () => void;
  onMessageSent: (msg: OrderMessage) => void;
}

export function OrderChatDrawer({
  orderId,
  token,
  lang,
  currentUserId,
  driverName,
  liveMessages,
  onClose,
  onMessageSent,
}: OrderChatDrawerProps) {
  const [messages, setMessages] = useState<OrderMessage[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!orderId) return;
    apiRequest<{ messages: OrderMessage[] }>(
      `/api/orders/${orderId}/messages`,
      {},
      token
    )
      .then((res) => setMessages(res.messages))
      .catch(() => setMessages([]));
  }, [orderId, token]);

  useEffect(() => {
    if (!orderId) return;
    const forOrder = liveMessages.filter((m) => m.orderId === orderId);
    if (forOrder.length === 0) return;
    setMessages((prev) => {
      const seen = new Set(prev.map((p) => p.id));
      const merged = [...prev];
      for (const m of forOrder) {
        if (!seen.has(m.id)) merged.push(m);
      }
      return merged;
    });
  }, [liveMessages, orderId]);

  if (!orderId) return null;

  const sendMessage = async (payloadText?: string) => {
    const content = (payloadText ?? text).trim();
    if (!content) return;
    setSending(true);
    try {
      const res = await apiRequest<{ message: OrderMessage }>(
        `/api/orders/${orderId}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({ text: content }),
        },
        token
      );
      setMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
      onMessageSent(res.message);
      if (!payloadText) setText('');
    } finally {
      setSending(false);
    }
  };

  const quickReplies =
    lang === 'ar'
      ? [
          'أنا متواجد عند البوابة الرئيسية',
          'اتصل بي فور وصولك',
          'من فضلك اترك الطلب مع الأمن',
        ]
      : [
          'I am at the main entrance',
          'Please call on arrival',
          'Please leave with security',
        ];

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[82vh]">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center">
              <MessageSquare className="w-4 h-4" />
            </div>
            <div>
              <h4 className="font-extrabold text-sm text-slate-900">
                {lang === 'ar'
                  ? `محادثة مع ${driverName || 'الكابتن'}`
                  : `Chat with ${driverName || 'Driver'}`}
              </h4>
              <p className="text-[11px] text-slate-500">{orderId}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-slate-50 min-h-[220px]">
          {messages.length === 0 ? (
            <div className="text-center text-xs text-slate-400 py-10">
              {lang === 'ar'
                ? 'ابدأ محادثة فورية مع الكابتن لتنسيق التسليم'
                : 'Start a live chat with your delivery rider'}
            </div>
          ) : (
            messages.map((m) => {
              const mine = m.senderId === currentUserId;
              return (
                <div
                  key={m.id}
                  className={`flex ${mine ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-xs shadow-sm ${
                      mine
                        ? 'bg-teal-600 text-white'
                        : 'bg-white border border-slate-200 text-slate-800'
                    }`}
                  >
                    <div className="font-bold text-[10px] opacity-75 mb-0.5">
                      {m.senderName}
                    </div>
                    <div>{m.text}</div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="p-3 border-t border-slate-100 space-y-2 bg-white rounded-b-3xl">
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {quickReplies.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => sendMessage(q)}
                className="px-2.5 py-1 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-bold whitespace-nowrap"
              >
                {q}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                lang === 'ar' ? 'اكتب رسالتك للدليفري...' : 'Message your driver...'
              }
              className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            <button
              type="submit"
              disabled={sending}
              className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center gap-1"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
