import { useState, useRef, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useAthenaWords, useVoice } from "@/lib/athenaVoice";
import { WORDS } from "@shared/athena-words";
import { loaded } from "@/lib/loaded";
import { MessageSquare, Send, Paperclip, FileText, Copy, Check, Bot, User, Unplug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { AIChatMessage as StoredMessage } from "@shared/schema";
import type { AlertsBeside, SummarySwitch } from "@shared/assistant-alerts";
import SummaryCard from "@/components/assistant/SummaryCard";
import AlertsCard from "@/components/assistant/AlertsCard";
import BesideAnswer, { turnedBack } from "@/components/assistant/BesideAnswer";

/** A message as the server sends it: one about alerts with what Athena counted (server/assistant-alerts.ts). */
type AIChatMessage = StoredMessage & { alerts?: AlertsBeside };

interface AssistantStatus {
  configured: boolean;
  model: string | null;
  detail: string;
}
import GlassCard from "@/components/GlassCard";
import PageHeader from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { format } from "date-fns";

export default function AIChat() {
  const { toast } = useToast();
  const say = useAthenaWords();
  const { speaks } = useVoice();
  const [message, setMessage] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Read error-first (lib/loaded.ts): the conversation is refetched after
  // every message sent, and a refetch that failed used to leave the last list
  // on screen as if it were the whole conversation.
  const messages$ = loaded(useQuery<AIChatMessage[]>({
    queryKey: ["/api/chat"],
  }));
  const messages = messages$.state === "ready" ? messages$.data : [];
  const answered = new Set(messages.map((one) => one.alerts?.answers ?? null));
  const isLoading = messages$.state === "loading";
  const messagesFailed = messages$.state === "error";
  // A failed read is not an empty conversation: its counts are unknown.
  const tally = (n: number) => (messagesFailed ? "—" : n);

  // Whether an assistant is connected, as the server last said -- or unknown.
  // A failed read is neither "connected" nor "not connected".
  const assistant$ = loaded(useQuery<AssistantStatus>({
    queryKey: ["/api/assistant/status"],
  }));
  const assistant = assistant$.state === "ready" ? assistant$.data : undefined;

  // Whether the summary of this deployment goes with a message, as the line under the composer says it.
  const summary$ = loaded(useQuery<SummarySwitch>({ queryKey: ["/api/assistant/deployment"] }));
  const summaryOn = summary$.state === "ready" ? summary$.data.on : null;

  const sendMutation = useMutation({
    mutationFn: async (text: string) => {
      const response = await apiRequest("POST", "/api/chat", { message: text, voice: speaks });
      return (await response.json()) as {
        message: AIChatMessage;
        reply: AIChatMessage | null;
        error?: string;
      };
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/chat"] });
      setMessage("");
      // The reply comes back from the server or it does not come back. What
      // used to be here picked one of five strings out of this file at random
      // and POSTed it as an AI message -- so the record could not tell an
      // answer from a placeholder, and three messages in the same sentence
      // came round again.
      if (result.error) {
        toast({
          title: "The assistant did not answer",
          description: result.error,
          variant: "destructive",
        });
      }
    },
    onError: (error: Error) => {
      toast({
        title: "Send Failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const handleSend = () => {
    if (!message.trim()) return;
    
    sendMutation.mutate(message.trim());
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    toast({
      title: "Copied",
      description: "Message copied to clipboard",
    });
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleFileSelect = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      toast({
        title: "File Selected",
        description: `${files[0].name} ready to upload`,
      });
    }
  };

  useEffect(() => {
    // The conversation alone moves to its end: the page stays where it is, with the switches at its top.
    const box = messagesEndRef.current?.parentElement;
    if (box) box.scrollTop = box.scrollHeight;
  }, [messages]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-solid border-primary border-r-transparent"></div>
      </div>
    );
  }

  return (
    <div>
      <div className="mx-auto max-w-[1240px] px-4 py-6 md:px-8 space-y-6 max-w-5xl">
        <div>
          <PageHeader
            className="min-w-0 flex-1"
            title="AI Assistant"
            icon={<MessageSquare />}
            description="Ask the assistant. It has no tools: it stops, approves, closes and changes nothing."
          />
        </div>

        {assistant$.state === "error" && (
          <GlassCard ruling>
            <p className="text-sm text-muted-foreground" data-testid="text-assistant-unread">
              Could not check whether an assistant is connected: {assistant$.message}
            </p>
          </GlassCard>
        )}

        {assistant && !assistant.configured && (
          <GlassCard ruling>
            <div className="flex gap-3 items-start">
              <Unplug className="w-5 h-5 mt-0.5 athena-gold shrink-0" />
              <div className="space-y-1">
                <div className="athena-label">No assistant connected</div>
                <p
                  className="text-sm text-muted-foreground"
                  data-testid="text-assistant-detail"
                >
                  {assistant.detail}
                </p>
                <p className="text-sm text-muted-foreground">
                  What you type is still kept, so this stays a record of the
                  conversation. It will not be answered.
                </p>
              </div>
            </div>
          </GlassCard>
        )}

        <SummaryCard />
        <AlertsCard />

        {/* Chat Container */}
        <div>
          <GlassCard className="overflow-hidden">
            <CardHeader className="border-b">
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2">
                  <Bot className="w-5 h-5 text-primary" />
                  Athena AI Assistant
                </CardTitle>
                {/* What the badge says is now a fact about the deployment.
                    It was the literal word "Online" beside a pulsing green
                    dot, hardcoded -- so it read Online on a machine with no
                    assistant configured at all, which is the same defect as
                    the five canned replies wearing a smaller badge. */}
                <Badge
                  variant={assistant?.configured ? "default" : "outline"}
                  className="gap-1"
                  data-testid="badge-assistant"
                >
                  <div
                    className={`w-2 h-2 rounded-full ${
                      assistant?.configured ? "" : ""
                    }`}
                    style={{
                      background: assistant?.configured
                        ? "hsl(var(--primary))"
                        : "hsl(var(--sev-info))",
                    }}
                  />
                  {assistant
                    ? assistant.configured ? assistant.model : "Not connected"
                    : assistant$.state === "error" ? "Status unknown" : "Checking…"}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {/* Messages Area */}
              <div className="h-[500px] overflow-y-auto p-6 space-y-4" data-testid="chat-messages">
                  {messages.map((msg, index) => {
                    const isUser = msg.sender === "user";
                    const isCopied = copiedId === msg.id;
                    const words = turnedBack(msg.message, msg.alerts?.standIns);

                    return (
                      <div
                        key={msg.id}
                        className={`flex gap-3 ${isUser ? "flex-row-reverse" : "flex-row"}`}
                        data-testid={`message-${msg.id}`}
                      >
                        {/* Avatar */}
                        <div className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 ${
                          isUser ? "bg-primary/20" : "bg-primary/20"
                        }`}>
                          {isUser ? (
                            <User className="w-5 h-5 text-primary" />
                          ) : (
                            <Bot className="w-5 h-5 text-primary" />
                          )}
                        </div>

                        {/* Message Bubble */}
                        <div className={`min-w-0 flex-1 space-y-1 ${msg.alerts ? "sm:max-w-[80%]" : "max-w-[70%]"}`}>
                          <div className={`flex items-center gap-2 ${isUser ? "flex-row-reverse" : "flex-row"}`}>
                            <span className="text-sm font-semibold">
                              {isUser ? "You" : "Athena AI"}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {format(new Date(msg.timestamp), "h:mm a")}
                            </span>
                          </div>
                          
                          <div className={`relative group ${isUser ? "text-right" : "text-left"}`}>
                            <div className={`inline-block p-3 rounded-lg ${
                              isUser 
                                ? "bg-primary text-primary-foreground" 
                                : "bg-muted"
                            }`}>
                              <p className="whitespace-pre-wrap break-words">
                                {words}
                              </p>
                            </div>
                            
                            <Button
                              variant="ghost"
                              size="icon"
                              className={`absolute top-1 h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity ${
                                isUser ? "left-0" : "right-0"
                              }`}
                              onClick={() => handleCopy(words, msg.id)}
                              data-testid={`button-copy-${msg.id}`}
                            >
                              {isCopied ? (
                                <Check className="w-3 h-3" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </Button>
                          </div>
                          {msg.alerts && (!isUser || !answered.has(msg.id)) && <BesideAnswer alerts={msg.alerts} answered={!isUser} />}
                        </div>
                      </div>
                    );
                  })}
                
                {messages.length === 0 && (
                  <div className="flex items-center justify-center h-full">
                    <div className="text-center space-y-2">
                      <Bot className="w-16 h-16 text-muted-foreground mx-auto opacity-50" />
                      <p className="text-muted-foreground">
                        {messages$.state === "error"
                          ? `Could not load the conversation: ${messages$.message}`
                          : say(WORDS.noMessageYet, assistant?.configured === true)}
                      </p>
                    </div>
                  </div>
                )}
                
                <div ref={messagesEndRef} />
              </div>

              {/* Input Area */}
              <div className="border-t p-4 bg-background/50 backdrop-blur">
                <div className="flex gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    className="hidden"
                    onChange={handleFileChange}
                    accept="image/*,.pdf,.txt,.doc,.docx"
                  />
                  
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={handleFileSelect}
                    data-testid="button-attach-file"
                  >
                    <Paperclip className="w-4 h-4" />
                  </Button>

                  <div className="flex-1 relative">
                    <Textarea
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      onKeyDown={handleKeyDown}
                      placeholder={
                        assistant?.configured
                          ? `${summaryOn ? "Ask about this deployment…" : "Ask the assistant…"} (Shift+Enter for a new line)`
                          : "No assistant is connected. This will be kept, not answered."
                      }
                      className="resize-none pr-12 min-h-[60px]"
                      data-testid="input-message"
                    />
                  </div>

                  <Button
                    onClick={handleSend}
                    disabled={!message.trim() || sendMutation.isPending}
                    size="icon"
                    className="self-end"
                    data-testid="button-send"
                  >
                    <Send className="w-4 h-4" />
                  </Button>
                </div>

                {/* Where the text goes, said before it goes. This product's
                    subject matter is other companies' vulnerabilities, and an
                    operator pointing the assistant at a hosted provider is
                    sending to a third party -- so the disclosure sits under
                    the composer rather than in a settings page nobody opens. */}
                <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground">
                  <FileText className="w-3 h-3 shrink-0" />
                  {assistant?.configured ? (
                    <span data-testid="text-assistant-disclosure">
                      Sent to the configured endpoint as{" "}
                      <span className="athena-mono">{assistant.model}</span>{" "}
                      with this conversation.{" "}
                      {summaryOn === true
                        ? "A summary of this deployment goes with it: how many clients, sites and tests exist, the severity counts already on the record, and the names of the sites tested last."
                        : summaryOn === false
                          ? "Nothing about this deployment goes with it."
                          : summary$.state === "loading" ? "Checking whether a summary of this deployment goes with it." : "Whether a summary of this deployment goes with it could not be read."}{" "}
                      Never the contents of findings or documents: alerts go only with a question asked above.
                    </span>
                  ) : (
                    <span>Kept on this machine. Nothing is sent anywhere.</span>
                  )}
                </div>
                <p className="mt-1 text-xs text-muted-foreground" data-testid="text-assistant-is-an-ai">
                  This assistant is an AI. Its answers can be wrong, and Athena did not check them.
                </p>
              </div>
            </CardContent>
          </GlassCard>
        </div>

        {/* Chat Info */}
        <div>
          <Card>
            <CardContent className="pt-6">
              <div className="grid gap-4 md:grid-cols-3 text-center">
                <div className="space-y-1">
                  <p className="text-sm text-muted-foreground">Total Messages</p>
                  <p className="text-2xl font-bold" data-testid="text-total-messages">
                    {tally(messages.length)}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-sm text-muted-foreground">AI Responses</p>
                  <p className="text-2xl font-bold" data-testid="text-ai-responses">
                    {tally(messages.filter(m => m.sender === "ai").length)}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-sm text-muted-foreground">Your Messages</p>
                  <p className="text-2xl font-bold" data-testid="text-user-messages">
                    {tally(messages.filter(m => m.sender === "user").length)}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
