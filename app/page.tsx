"use client";
import React, { useState, useEffect, useRef } from "react";
import { io, Socket } from "socket.io-client";
import {
  Play,
  Users,
  Video,
  Monitor,
  Heart,
  Image as ImageIcon,
  Copy,
  Check,
  Send,
  Sparkles,
  Wifi,
  WifiOff,
  PhoneOff,
  Radio,
} from "lucide-react";

const SERVER_URL = "https://saathplay-server.onrender.com";

export default function SaathPlay() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [roomId, setRoomId] = useState("");
  const [inputRoom, setInputRoom] = useState("");
  const [joined, setJoined] = useState(false);
  const [copied, setCopied] = useState(false);
  const [partnerStatus, setPartnerStatus] = useState("Partner ka intezar...");

  // Video & Live Stream State
  const [videoUrl, setVideoUrl] = useState(
    "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4"
  );
  const [urlInput, setUrlInput] = useState("");
  const [isStreamingLocal, setIsStreamingLocal] = useState(false);
  const [receivingLiveVideo, setReceivingLiveVideo] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const isRemoteAction = useRef(false);
  const roomIdRef = useRef("");

  // WebRTC Refs
  const videoPeerRef = useRef<RTCPeerConnection | null>(null);
  const localVideoStreamRef = useRef<MediaStream | null>(null);

  const [isSharingScreen, setIsSharingScreen] = useState(false);
  const remoteScreenRef = useRef<HTMLVideoElement | null>(null);
  const screenPeerRef = useRef<RTCPeerConnection | null>(null);
  const localScreenStreamRef = useRef<MediaStream | null>(null);

  // Nudge & Chat State
  const [nudgeAlert, setNudgeAlert] = useState<string | null>(null);
  const [messages, setMessages] = useState<
    { sender: string; text?: string; image?: string; time: string }[]
  >([]);
  const [chatText, setChatText] = useState("");

  useEffect(() => {
    roomIdRef.current = roomId;
  }, [roomId]);

  useEffect(() => {
    const newSocket = io(SERVER_URL, {
      transports: ["websocket", "polling"],
    });
    setSocket(newSocket);

    newSocket.on("connect", () => setConnected(true));
    newSocket.on("disconnect", () => setConnected(false));

    newSocket.on("user-joined", () => {
      setPartnerStatus("Partner jud gaya hai!");
      showToast("Tumhara partner room mein aa gaya!");
      // Agar local video pehle se chal raha hai toh naye partner ko turant stream bhejo
      if (localVideoStreamRef.current) {
        startLiveVideoBroadcast(newSocket, roomIdRef.current, localVideoStreamRef.current);
      }
    });

    // Online URL Video Sync
    newSocket.on("video-action", (data: { type: string; currentTime: number; url?: string }) => {
      const video = videoRef.current;
      if (!video || receivingLiveVideo) return;
      isRemoteAction.current = true;

      if (data.type === "change-video" && data.url) {
        setReceivingLiveVideo(false);
        video.srcObject = null;
        setVideoUrl(data.url);
      } else if (data.type === "play") {
        if (Math.abs(video.currentTime - data.currentTime) > 0.8) {
          video.currentTime = data.currentTime;
        }
        video.play().catch(() => {});
      } else if (data.type === "pause") {
        video.currentTime = data.currentTime;
        video.pause();
      } else if (data.type === "seek") {
        video.currentTime = data.currentTime;
      }

      setTimeout(() => {
        isRemoteAction.current = false;
      }, 400);
    });

    // WebRTC Signaling (Handles both Local Video Broadcast & Screen Share)
    newSocket.on(
      "webrtc-offer",
      async (payload: { offer: RTCSessionDescriptionInit; channel?: string } | RTCSessionDescriptionInit) => {
        const offer = "offer" in payload ? payload.offer : payload;
        const channel = "channel" in payload && payload.channel ? payload.channel : "screen";

        const pc = setupPeer(newSocket, roomIdRef.current, channel);
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        newSocket.emit("webrtc-answer", {
          roomId: roomIdRef.current,
          answer,
          channel,
        });
      }
    );

    newSocket.on(
      "webrtc-answer",
      async (payload: { answer: RTCSessionDescriptionInit; channel?: string } | RTCSessionDescriptionInit) => {
        const answer = "answer" in payload ? payload.answer : payload;
        const channel = "channel" in payload && payload.channel ? payload.channel : "screen";
        const targetPeer = channel === "video" ? videoPeerRef.current : screenPeerRef.current;
        if (targetPeer) {
          await targetPeer.setRemoteDescription(new RTCSessionDescription(answer));
        }
      }
    );

    newSocket.on(
      "webrtc-ice",
      async (payload: { candidate: RTCIceCandidateInit; channel?: string } | RTCIceCandidateInit) => {
        const candidate = "candidate" in payload ? payload.candidate : payload;
        const channel = "channel" in payload && payload.channel ? payload.channel : "screen";
        const targetPeer = channel === "video" ? videoPeerRef.current : screenPeerRef.current;
        if (targetPeer && candidate) {
          await targetPeer.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
        }
      }
    );

    // Silent Nudge
    newSocket.on("receive-nudge", (data: { message: string }) => {
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        navigator.vibrate([200, 100, 200]);
      }
      showToast(data.message || "Partner ne tumhe yaad kiya!");
    });

    // Chat & Photo Transfer
    newSocket.on("receive-message", (data: { text?: string; image?: string; time: string }) => {
      setMessages((prev) => [...prev, { sender: "Partner", ...data }]);
    });

    return () => {
      newSocket.disconnect();
    };
  }, []);

  const setupPeer = (sock: Socket, activeRoom: string, channel: string) => {
    const pc = new RTCPeerConnection({
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
      ],
    });

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        sock.emit("webrtc-ice", {
          roomId: activeRoom,
          candidate: event.candidate,
          channel,
        });
      }
    };

    pc.ontrack = (event) => {
      if (channel === "video") {
        setReceivingLiveVideo(true);
        if (videoRef.current) {
          videoRef.current.srcObject = event.streams[0];
          videoRef.current.play().catch(() => {});
        }
        showToast("Partner apna video live dikha raha hai!");
      } else {
        if (remoteScreenRef.current) {
          remoteScreenRef.current.srcObject = event.streams[0];
        }
      }
    };

    if (channel === "video") {
      videoPeerRef.current?.close();
      videoPeerRef.current = pc;
    } else {
      screenPeerRef.current?.close();
      screenPeerRef.current = pc;
    }

    return pc;
  };

  const startLiveVideoBroadcast = async (
    sock: Socket,
    activeRoom: string,
    stream: MediaStream
  ) => {
    const pc = setupPeer(sock, activeRoom, "video");
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    sock.emit("webrtc-offer", { roomId: activeRoom, offer, channel: "video" });
  };

  const showToast = (msg: string) => {
    setNudgeAlert(msg);
    setTimeout(() => setNudgeAlert(null), 4000);
  };

  const createRoom = () => {
    const code = Math.random().toString(36).substring(2, 8).toUpperCase();
    setRoomId(code);
    roomIdRef.current = code;
    setInputRoom(code);
    socket?.emit("join-room", code);
    setJoined(true);
  };

  const joinRoom = () => {
    const code = inputRoom.trim().toUpperCase();
    if (!code) return;
    setRoomId(code);
    roomIdRef.current = code;
    socket?.emit("join-room", code);
    setJoined(true);
    setPartnerStatus("Room se jud gaye!");
  };

  const copyRoomCode = () => {
    navigator.clipboard.writeText(roomId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Online MP4 Link Loader
  const emitVideoEvent = (type: string, extraUrl?: string) => {
    if (isRemoteAction.current || isStreamingLocal || receivingLiveVideo || !socket || !roomId)
      return;
    const currentTime = videoRef.current?.currentTime || 0;
    socket.emit("video-action", { roomId, type, currentTime, url: extraUrl });
  };

  const handleLoadNewVideo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    setIsStreamingLocal(false);
    setReceivingLiveVideo(false);
    if (videoRef.current) videoRef.current.srcObject = null;
    setVideoUrl(urlInput.trim());
    emitVideoEvent("change-video", urlInput.trim());
    setUrlInput("");
  };

  // Local Video File -> Auto Live Stream to Partner!
  const handleLocalVideoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !videoRef.current || !socket) return;

    setReceivingLiveVideo(false);
    videoRef.current.srcObject = null;
    const localBlob = URL.createObjectURL(file);
    setVideoUrl(localBlob);

    videoRef.current.onloadeddata = async () => {
      try {
        const vidEl = videoRef.current as HTMLVideoElement & {
          captureStream?: () => MediaStream;
          mozCaptureStream?: () => MediaStream;
        };
        const stream = vidEl.captureStream
          ? vidEl.captureStream()
          : vidEl.mozCaptureStream
          ? vidEl.mozCaptureStream()
          : null;

        if (stream) {
          localVideoStreamRef.current = stream;
          setIsStreamingLocal(true);
          await vidEl.play().catch(() => {});
          await startLiveVideoBroadcast(socket, roomIdRef.current, stream);
          showToast("Video seedha partner ke screen par live stream ho raha hai!");
        }
      } catch {
        showToast("Live stream shuru karne ke liye video Play dabao.");
      }
    };
  };

  // Screen Share
  const startScreenShare = async () => {
    try {
      if (!socket) return;
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true,
      });
      localScreenStreamRef.current = stream;
      setIsSharingScreen(true);

      const pc = setupPeer(socket, roomIdRef.current, "screen");
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit("webrtc-offer", { roomId: roomIdRef.current, offer, channel: "screen" });

      stream.getVideoTracks()[0].onended = () => stopScreenShare();
    } catch {
      showToast("Screen share cancel ya unsupported hai.");
    }
  };

  const stopScreenShare = () => {
    localScreenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenPeerRef.current?.close();
    setIsSharingScreen(false);
  };

  // Silent Nudge & Chat
  const sendNudge = (msg: string) => {
    socket?.emit("send-nudge", { roomId, message: msg });
    showToast("Nudge bhej diya gaya!");
  };

  const sendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    socket?.emit("send-message", { roomId, text: chatText, time });
    setMessages((prev) => [...prev, { sender: "You", text: chatText, time }]);
    setChatText("");
  };

  const handlePhotoShare = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = reader.result as string;
      const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      socket?.emit("send-message", { roomId, image: base64, time });
      setMessages((prev) => [...prev, { sender: "You", image: base64, time }]);
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100 font-sans">
      {nudgeAlert && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 bg-rose-600 text-white px-5 py-3 rounded-full shadow-lg flex items-center gap-2 animate-bounce">
          <Heart className="w-5 h-5 fill-white" />
          <span className="text-sm font-medium">{nudgeAlert}</span>
        </div>
      )}

      {/* Header */}
      <header className="border-b border-neutral-800 px-5 py-4 flex items-center justify-between bg-neutral-900/70 backdrop-blur">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-rose-600 flex items-center justify-center">
            <Sparkles className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight">SaathPlay</h1>
            <p className="text-xs text-neutral-400">Private Watch & Connect</p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs px-3 py-1.5 rounded-full bg-neutral-800">
          {connected ? (
            <>
              <Wifi className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-emerald-400">Server Live</span>
            </>
          ) : (
            <>
              <WifiOff className="w-3.5 h-3.5 text-amber-400" />
              <span className="text-amber-400">Connecting...</span>
            </>
          )}
        </div>
      </header>

      {/* Lobby */}
      {!joined ? (
        <main className="max-w-md mx-auto px-5 py-16 space-y-8">
          <div className="text-center space-y-2">
            <h2 className="text-2xl font-semibold">Ek Saath Dekho, Kahin Se Bhi</h2>
            <p className="text-sm text-neutral-400">
              Apna private room banao aur code share karke apne phone ki movies seedha partner ko dikhao.
            </p>
          </div>

          <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-6 space-y-5">
            <button
              onClick={createRoom}
              className="w-full py-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 font-medium transition flex items-center justify-center gap-2"
            >
              <Users className="w-5 h-5" />
              Naya Private Room Banao
            </button>

            <div className="relative flex items-center justify-center">
              <div className="border-t border-neutral-800 w-full" />
              <span className="bg-neutral-900 px-3 text-xs text-neutral-500 uppercase">Ya</span>
              <div className="border-t border-neutral-800 w-full" />
            </div>

            <div className="space-y-3">
              <input
                type="text"
                placeholder="Room Code dalo (jaise: A8K29P)"
                value={inputRoom}
                onChange={(e) => setInputRoom(e.target.value.toUpperCase())}
                className="w-full px-4 py-3 rounded-xl bg-neutral-950 border border-neutral-800 text-center tracking-widest uppercase focus:outline-none focus:border-rose-500"
              />
              <button
                onClick={joinRoom}
                className="w-full py-3 rounded-xl bg-neutral-800 hover:bg-neutral-700 font-medium transition"
              >
                Room Join Karo
              </button>
            </div>
          </div>
        </main>
      ) : (
        /* Room Screen */
        <main className="max-w-5xl mx-auto p-4 md:p-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-4">
            {/* Room Bar */}
            <div className="bg-neutral-900 border border-neutral-800 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="text-xs text-neutral-400">Room Code:</span>
                <span className="font-mono font-bold text-rose-400 tracking-wider text-base">
                  {roomId}
                </span>
                <button
                  onClick={copyRoomCode}
                  className="p-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300"
                >
                  {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
              <div className="flex items-center gap-2">
                {(isStreamingLocal || receivingLiveVideo) && (
                  <span className="flex items-center gap-1 text-xs bg-rose-600/20 text-rose-400 px-2.5 py-1 rounded-full">
                    <Radio className="w-3.5 h-3.5 animate-pulse" />
                    Live Movie Stream
                  </span>
                )}
                <span className="text-xs text-neutral-400">{partnerStatus}</span>
              </div>
            </div>

            {/* Video Player */}
            <div className="bg-black rounded-2xl overflow-hidden border border-neutral-800 shadow-xl">
              <video
                ref={videoRef}
                src={receivingLiveVideo ? undefined : videoUrl}
                controls
                playsInline
                onPlay={() => emitVideoEvent("play")}
                onPause={() => emitVideoEvent("pause")}
                onSeeked={() => emitVideoEvent("seek")}
                className="w-full aspect-video bg-black"
              />
            </div>

            {/* Controls */}
            <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-4 space-y-3">
              <form onSubmit={handleLoadNewVideo} className="flex gap-2">
                <input
                  type="text"
                  placeholder="Direct MP4 Video Link paste karo..."
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  className="flex-1 px-3.5 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-sm focus:outline-none focus:border-rose-500"
                />
                <button
                  type="submit"
                  className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-sm font-medium flex items-center gap-1.5"
                >
                  <Video className="w-4 h-4" />
                  Load
                </button>
              </form>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <label className="cursor-pointer px-4 py-2.5 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-rose-300 text-xs font-medium flex items-center gap-2">
                  <Play className="w-3.5 h-3.5 text-rose-400" />
                  Phone/PC se Video Chuno (Live Dikhao)
                  <input type="file" accept="video/*" onChange={handleLocalVideoFile} className="hidden" />
                </label>

                {!isSharingScreen ? (
                  <button
                    onClick={startScreenShare}
                    className="px-3.5 py-2.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs font-medium flex items-center gap-2"
                  >
                    <Monitor className="w-3.5 h-3.5 text-sky-400" />
                    Screen Share Karo
                  </button>
                ) : (
                  <button
                    onClick={stopScreenShare}
                    className="px-3.5 py-2.5 rounded-xl bg-red-600/20 text-red-400 border border-red-600/40 text-xs font-medium flex items-center gap-2"
                  >
                    <PhoneOff className="w-3.5 h-3.5" />
                    Screen Share Roko
                  </button>
                )}
              </div>
            </div>

            {/* Partner Screen Stream */}
            <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-3">
              <p className="text-xs text-neutral-400 mb-2 flex items-center gap-1.5">
                <Monitor className="w-3.5 h-3.5 text-sky-400" />
                Partner Live Screen Stream
              </p>
              <video
                ref={remoteScreenRef}
                autoPlay
                playsInline
                className="w-full max-h-60 rounded-xl bg-neutral-950 object-contain"
              />
            </div>
          </div>

          {/* Right Column */}
          <div className="space-y-4">
            <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-4 space-y-3">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <Heart className="w-4 h-4 text-rose-500 fill-rose-500" />
                Silent Nudges (Vibrate Alert)
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => sendNudge("Miss you!")}
                  className="py-2 px-3 rounded-xl bg-neutral-800 hover:bg-rose-600/20 text-xs transition"
                >
                  Miss You
                </button>
                <button
                  onClick={() => sendNudge("Video start karein?")}
                  className="py-2 px-3 rounded-xl bg-neutral-800 hover:bg-rose-600/20 text-xs transition"
                >
                  Start Karein?
                </button>
                <button
                  onClick={() => sendNudge("Ek minute ruko!")}
                  className="py-2 px-3 rounded-xl bg-neutral-800 hover:bg-rose-600/20 text-xs transition"
                >
                  1 Min Ruko
                </button>
                <button
                  onClick={() => sendNudge("Free ho toh call karo")}
                  className="py-2 px-3 rounded-xl bg-neutral-800 hover:bg-rose-600/20 text-xs transition"
                >
                  Call Karo
                </button>
              </div>
            </div>

            {/* Chat & Photo Share */}
            <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-4 flex flex-col h-[380px]">
              <h3 className="text-sm font-semibold mb-3">Quick Chat & Photo Share</h3>

              <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
                {messages.length === 0 && (
                  <p className="text-xs text-neutral-500 text-center mt-12">
                    Yahan message ya turant photo share karo...
                  </p>
                )}
                {messages.map((m, i) => (
                  <div
                    key={i}
                    className={`p-2.5 rounded-xl max-w-[85%] text-xs ${
                      m.sender === "You"
                        ? "ml-auto bg-rose-600 text-white"
                        : "bg-neutral-800 text-neutral-200"
                    }`}
                  >
                    {m.image && (
                      <img src={m.image} alt="Shared" className="rounded-lg mb-1 max-h-40 object-cover" />
                    )}
                    {m.text && <p>{m.text}</p>}
                    <span className="block text-[10px] opacity-70 mt-1 text-right">{m.time}</span>
                  </div>
                ))}
              </div>

              <form onSubmit={sendChat} className="flex items-center gap-2 pt-3 border-t border-neutral-800 mt-2">
                <label className="cursor-pointer p-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300">
                  <ImageIcon className="w-4 h-4" />
                  <input type="file" accept="image/*" onChange={handlePhotoShare} className="hidden" />
                </label>
                <input
                  type="text"
                  placeholder="Message likho..."
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-xs focus:outline-none"
                />
                <button
                  type="submit"
                  className="p-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
        </main>
      )}
    </div>
  );
}