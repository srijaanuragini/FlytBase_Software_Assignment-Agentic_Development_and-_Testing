import { useState, type FormEvent } from 'react';
import { useIncidentStore } from '../store/incident.store';
import { TESTIDS } from '../testids';

function fmtTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function ChatPanel() {
  const incident = useIncidentStore((s) => s.activeIncident);
  const me = useIncidentStore((s) => s.me);
  const chatChannel = useIncidentStore((s) => s.chatChannel);
  const dmRecipientId = useIncidentStore((s) => s.dmRecipientId);
  const setChatChannel = useIncidentStore((s) => s.setChatChannel);
  const sendMessage = useIncidentStore((s) => s.sendMessage);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  if (!incident) return null;
  const isReadOnly = incident.status === 'ended' || me?.role === 'observer' || !me;
  const peers = incident.participants.filter((p) => p.id !== me?.id && p.presence !== 'left');

  const visibleMessages = incident.messages.filter((m) => {
    if (chatChannel === 'group') return m.channel === 'group';
    if (!me) return false;
    return (
      m.channel === 'dm' &&
      ((m.senderId === me.id && m.recipientId === dmRecipientId) ||
        (m.senderId === dmRecipientId && m.recipientId === me.id))
    );
  });

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || isReadOnly || sending) return;
    if (chatChannel === 'dm' && !dmRecipientId) return;
    setSending(true);
    const ok = await sendMessage(text);
    setSending(false);
    if (ok) setText('');
  };

  return (
    <section className="panel chat-panel">
      <div className="chat-tabs" role="tablist" aria-label="Message channels">
        <button
          type="button"
          role="tab"
          aria-selected={chatChannel === 'group'}
          className={`tab-btn ${chatChannel === 'group' ? 'active' : ''}`}
          onClick={() => setChatChannel('group', null)}
        >
          Group ({incident.messages.filter((m) => m.channel === 'group').length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={chatChannel === 'dm'}
          className={`tab-btn ${chatChannel === 'dm' ? 'active' : ''}`}
          onClick={() => setChatChannel('dm', dmRecipientId ?? peers[0]?.id ?? null)}
        >
          Direct ({incident.messages.filter((m) => m.channel === 'dm').length})
        </button>
      </div>

      {chatChannel === 'dm' && (
        <div className="dm-select-row">
          <label htmlFor="dm-peer" className="muted" style={{ fontSize: 11 }}>
            To:
          </label>
          <select
            id="dm-peer"
            value={dmRecipientId ?? ''}
            onChange={(e) => setChatChannel('dm', e.target.value || null)}
          >
            <option value="">Select participant…</option>
            {peers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.role})
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="chat-messages" data-testid={TESTIDS.chatMessages} role="log" aria-live="polite">
        {visibleMessages.map((m) => (
          <div key={m.id} className={`chat-msg ${m.senderId === me?.id ? 'mine' : ''}`} data-msg-id={m.id}>
            <div className="chat-msg-head">
              <strong>{m.senderName}</strong>
              {m.channel === 'dm' && m.recipientName && <span className="muted">→ {m.recipientName}</span>}
              <span className="muted chat-time">{fmtTime(m.timestamp)}</span>
            </div>
            <div className="chat-msg-body">{m.text}</div>
          </div>
        ))}
        {visibleMessages.length === 0 && (
          <div className="muted empty-hint">
            {chatChannel === 'dm' && !dmRecipientId ? 'Select a responder to start a direct message.' : 'No messages yet.'}
          </div>
        )}
      </div>

      <form className="chat-form" onSubmit={handleSubmit}>
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={isReadOnly || (chatChannel === 'dm' && !dmRecipientId)}
          placeholder={
            incident.status === 'ended'
              ? 'Incident ended (read-only)'
              : me?.role === 'observer'
                ? 'Observers are read-only'
                : chatChannel === 'dm'
                  ? 'Send direct message…'
                  : 'Send message to team…'
          }
          data-testid={TESTIDS.chatInput}
          aria-label="Message text"
        />
        <button
          type="submit"
          className="btn btn-primary"
          disabled={isReadOnly || sending || !text.trim() || (chatChannel === 'dm' && !dmRecipientId)}
          data-testid={TESTIDS.chatSendBtn}
        >
          Send
        </button>
      </form>
    </section>
  );
}
