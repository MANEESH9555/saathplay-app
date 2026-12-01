"use client";
import React, { useState, useEffect, useRef } from "react";
import { io, Socket } from "socket.io-client";
import {
  Play,
  Users,
  Video,
  VideoOff,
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
  Phone,
  Mic,
  MicOff,
  Camera,
  Music,
  Film,
  X,
  SwitchCamera,
  Bell,
  BellRing,
} from "lucide-react";

const SERVER_URL = "https://saathplay-server.onrender.com";

type ParsedMedia =
  | { kind: "youtube"; id: string; rawUrl: string }
  | { kind: "iframe"; src: string; label: string; rawUrl: string }
  | { kind: "video"; src: string; rawUrl: string };

function parseMediaUrl(raw: string): ParsedMedia {
  const url = raw.trim();

  const ytMatch = url.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|v\/|shorts\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  if (ytMatch) return { kind: "youtube", id: ytMatch[1], rawUrl: url };

  const vimeoMatch = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  if (vimeoMatch) {
    return {
      kind: "iframe",
      src: `https://player.vimeo.com/video/${vimeoMatch[1]}?autoplay=1`,
      label: "Vimeo",
      rawUrl: url,
    };
  }

  const dmMatch = url.match(/(?:dailymotion\.com\/video\/|dai\.ly\/)([a-zA-Z0-9]+)/);
  if (dmMatch) {
    return {
      kind: "iframe",
      src: `https://www.dailymotion.com/embed/video/${dmMatch[1]}?autoplay=1`,
      label: "Dailymotion",
      rawUrl: url,
    };
  }

  const driveMatch = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (driveMatch) {
    return {
      kind: "iframe",
      src: `https://drive.google.com/file/d/${driveMatch[1]}/preview`,
      label: "Google Drive",
      rawUrl: url,
    };
  }

  if (/\.(mp4|webm|ogg|mov|m3u8)(\?.*)?$/i.test(url) || url.startsWith("blob:")) {
    return { kind: "video", src: url, rawUrl: url };
  }

  return { kind: "iframe", src: url, label: "Web Player", rawUrl: url };
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        elementId: string | HTMLElement,
        options: {
          videoId: string;
          playerVars?: Record<string, number | string>;
          events?: {
            onReady?: (event: { target: YTPlayer }) => void;
            onStateChange?: (event: { data: number; target: YTPlayer }) => void;
          };
        }
      ) => YTPlayer;
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayer {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  getPlayerState: () => number;
  loadVideoById: (videoId: string) => void;
  destroy: () => void;
}

interface ChatMessage {
  id: string;
  sender: string;
  text?: string;
  image?: string;
  video?: string;
  audio?: string;
  isSnap?: boolean;
  filterName?: string;
  reactions?: string[];
  time: string;
}

const CAMERA_FILTERS = [
  { id: "normal", name: "Normal", css: "none", overlay: "none" },
  { id: "glow", name: "Soft Glow", css: "brightness(1.12) contrast(1.04) saturate(1.18)", overlay: "none" },
  { id: "rose", name: "Warm Rose", css: "sepia(0.18) saturate(1.35) brightness(1.06) hue-rotate(-12deg)", overlay: "hearts" },
  { id: "love", name: "Love Frame", css: "brightness(1.08) saturate(1.2)", overlay: "loveframe" },
  { id: "cool", name: "Cool Blue", css: "contrast(1.08) saturate(1.15) hue-rotate(14deg) brightness(1.03)", overlay: "none" },
  { id: "vintage", name: "Vintage", css: "sepia(0.45) contrast(1.12) brightness(0.96)", overlay: "none" },
  { id: "bw", name: "B&W Noir", css: "grayscale(1) contrast(1.22)", overlay: "none" },
];

const QUICK_REACTIONS = ["❤️", "😍", "😂", "🔥", "😢", "👍"];

export default function SaathPlay() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [roomId, setRoomId] = useState("");
  const [inputRoom, setInputRoom] = useState("");
  const [joined, setJoined] = useState(false);
  const [copied, setCopied] = useState(false);
  const [partnerJoined, setPartnerJoined] = useState(false);
  const [partnerStatus, setPartnerStatus] = useState("Partner ka intezar...");

  // Always-On Couple Channel & Phone Notification State
  const [coupleCode, setCoupleCode] = useState("");
  const [notifEnabled, setNotifEnabled] = useState(false);
  const [quickAlertMsg, setQuickAlertMsg] = useState("Miss You ❤️ SaathPlay par aao!");

  const defaultMp4 =
    "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4";
  const [media, setMedia] = useState<ParsedMedia>({
    kind: "video",
    src: defaultMp4,
    rawUrl: defaultMp4,
  });
  const [urlInput, setUrlInput] = useState("");
  const [isStreamingLocal, setIsStreamingLocal] = useState(false);
  const [receivingLiveVideo, setReceivingLiveVideo] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ytPlayerRef = useRef<YTPlayer | null>(null);
  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const isRemoteAction = useRef(false);
  const roomIdRef = useRef("");
  const joinedRef = useRef(false);
  const roomJoinedAtRef = useRef<number>(0);
  const coupleCodeRef = useRef("");
  const partnerJoinedRef = useRef(false);
  const mediaRef = useRef<ParsedMedia>(media);
  const lastYtTimeRef = useRef<number>(0);

  // WebRTC Refs (Local Movie + Screen Share)
  const videoPeerRef = useRef<RTCPeerConnection | null>(null);
  const localVideoStreamRef = useRef<MediaStream | null>(null);

  const [isSharingScreen, setIsSharingScreen] = useState(false);
  const [partnerScreenActive, setPartnerScreenActive] = useState(false);
  const [screenNotice, setScreenNotice] = useState("Partner abhi screen share nahi kar raha hai");
  const remoteScreenRef = useRef<HTMLVideoElement | null>(null);
  const remoteScreenStreamRef = useRef<MediaStream | null>(null);
  const localScreenPreviewRef = useRef<HTMLVideoElement | null>(null);
  const screenPeerRef = useRef<RTCPeerConnection | null>(null);
  const localScreenStreamRef = useRef<MediaStream | null>(null);

  // Voice & Video Call State
  const [callMode, setCallMode] = useState<"none" | "audio" | "video">("none");
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [partnerInCall, setPartnerInCall] = useState(false);
  const callPeerRef = useRef<RTCPeerConnection | null>(null);
  const localCallStreamRef = useRef<MediaStream | null>(null);
  const localCallVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteCallVideoRef = useRef<HTMLVideoElement | null>(null);

  // Together Music Player State
  const [musicUrl, setMusicUrl] = useState("");
  const [musicInput, setMusicInput] = useState("");
  const [showMusicBar, setShowMusicBar] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const isRemoteMusicAction = useRef(false);

  // Instant Camera Snap + Filters State
  const [cameraOpen, setCameraOpen] = useState(false);
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [selectedFilterId, setSelectedFilterId] = useState("glow");
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  // Voice Note Recorder State
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Nudge, Chat & Reaction Picker State
  const [nudgeAlert, setNudgeAlert] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatText, setChatText] = useState("");
  const [activeReactionMsgId, setActiveReactionMsgId] = useState<string | null>(null);

  const activeFilter =
    CAMERA_FILTERS.find((f) => f.id === selectedFilterId) || CAMERA_FILTERS[0];

  useEffect(() => {
    roomIdRef.current = roomId;
  }, [roomId]);

  useEffect(() => {
    joinedRef.current = joined;
  }, [joined]);

  useEffect(() => {
    coupleCodeRef.current = coupleCode;
  }, [coupleCode]);

  useEffect(() => {
    partnerJoinedRef.current = partnerJoined;
  }, [partnerJoined]);

  useEffect(() => {
    mediaRef.current = media;
  }, [media]);

  // Attach incoming partner screen stream as soon as the <video> mounts
  useEffect(() => {
    if (partnerScreenActive && remoteScreenRef.current && remoteScreenStreamRef.current) {
      remoteScreenRef.current.srcObject = remoteScreenStreamRef.current;
      remoteScreenRef.current.play().catch(() => {});
    }
  }, [partnerScreenActive]);

  // Attach own screen stream preview as soon as <video> mounts
  useEffect(() => {
    if (isSharingScreen && localScreenPreviewRef.current && localScreenStreamRef.current) {
      localScreenPreviewRef.current.srcObject = localScreenStreamRef.current;
      localScreenPreviewRef.current.play().catch(() => {});
    }
  }, [isSharingScreen]);

  // Cleanly stop any outgoing/incoming WebRTC local movie stream when switching media sources
  const resetMovieWebRTC = () => {
    localVideoStreamRef.current?.getTracks().forEach((t) => t.stop());
    localVideoStreamRef.current = null;
    videoPeerRef.current?.close();
    videoPeerRef.current = null;
    setIsStreamingLocal(false);
    setReceivingLiveVideo(false);
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  // Mark partner as present whenever any partner signal arrives
  const markPartnerPresent = () => {
    if (!partnerJoinedRef.current) {
      setPartnerJoined(true);
      partnerJoinedRef.current = true;
      setPartnerStatus("Partner jud gaya hai!");
    }
  };

  // Load Official YouTube IFrame API
  useEffect(() => {
    if (typeof window !== "undefined" && !window.YT) {
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      document.body.appendChild(tag);
    }
  }, []);

  // Two-Way YouTube Player Setup
  useEffect(() => {
    if (media.kind !== "youtube") {
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {}
        ytPlayerRef.current = null;
      }
      return;
    }

    const ytId = media.id;
    let cancelled = false;

    const initYouTubePlayer = () => {
      if (cancelled || !window.YT || !window.YT.Player || !ytHostRef.current) return;

      if (ytPlayerRef.current && typeof ytPlayerRef.current.loadVideoById === "function") {
        ytPlayerRef.current.loadVideoById(ytId);
        return;
      }

      ytHostRef.current.innerHTML = "";
      const targetDiv = document.createElement("div");
      ytHostRef.current.appendChild(targetDiv);

      ytPlayerRef.current = new window.YT.Player(targetDiv, {
        videoId: ytId,
        playerVars: {
          autoplay: 1,
          playsinline: 1,
          rel: 0,
          modestbranding: 1,
        },
        events: {
          onStateChange: (event) => {
            if (isRemoteAction.current || !socket || !roomIdRef.current) return;
            const currentTime = event.target.getCurrentTime?.() || 0;
            lastYtTimeRef.current = currentTime;

            if (event.data === 1) {
              socket.emit("video-action", {
                roomId: roomIdRef.current,
                type: "play",
                currentTime,
              });
            } else if (event.data === 2) {
              socket.emit("video-action", {
                roomId: roomIdRef.current,
                type: "pause",
                currentTime,
              });
            }
          },
        },
      });
    };

    if (window.YT && window.YT.Player) {
      initYouTubePlayer();
    } else {
      window.onYouTubeIframeAPIReady = initYouTubePlayer;
    }

    return () => {
      cancelled = true;
    };
  }, [media, socket]);

  // Detect YouTube manual seek
  useEffect(() => {
    if (media.kind !== "youtube" || !socket) return;
    const interval = setInterval(() => {
      const player = ytPlayerRef.current;
      if (!player || typeof player.getCurrentTime !== "function" || isRemoteAction.current) return;
      const now = player.getCurrentTime();
      if (Math.abs(now - lastYtTimeRef.current) > 2.2) {
        socket.emit("video-action", {
          roomId: roomIdRef.current,
          type: "seek",
          currentTime: now,
        });
      }
      lastYtTimeRef.current = now;
    }, 900);

    return () => clearInterval(interval);
  }, [media.kind, socket]);

  // Register Service Worker & Restore Saved Couple Channel on Startup
  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    if ("Notification" in window && Notification.permission === "granted") {
      setNotifEnabled(true);
    }

    const savedCouple = localStorage.getItem("saathplay_couple_code") || "SAATH26";
    setCoupleCode(savedCouple);
    coupleCodeRef.current = savedCouple;

    const params = new URLSearchParams(window.location.search);
    const inviteRoom = params.get("room");
    if (inviteRoom) {
      setInputRoom(inviteRoom.toUpperCase());
    }
  }, []);

  const triggerSystemNotification = async (title: string, body: string, targetRoom?: string) => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (Notification.permission !== "granted") return;

    const url = targetRoom ? `/?room=${encodeURIComponent(targetRoom)}` : "/";

    try {
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.ready;
        await reg.showNotification(title, {
          body,
          icon: "/icon",
          badge: "/icon",
          tag: "saathplay-alert",
          data: { url },
        });
        return;
      }
    } catch {}

    new Notification(title, { body, icon: "/icon" });
  };

  const enablePhoneNotifications = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      showToast("Is browser mein notifications supported nahi hain.");
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === "granted") {
      setNotifEnabled(true);
      showToast("Phone Notifications ON ho gayi hain!");
      triggerSystemNotification(
        "SaathPlay Connected ❤️",
        "Ab partner ka koi bhi message ya invite seedha notification mein aayega."
      );
    } else {
      showToast("Phone Settings se SaathPlay ki Notification allow karo.");
    }
  };

  const handleSaveCoupleCode = (val: string) => {
    const clean = val.toUpperCase().replace(/[^A-Z0-9]/g, "");
    setCoupleCode(clean);
    coupleCodeRef.current = clean;
    localStorage.setItem("saathplay_couple_code", clean);
    if (socket && clean.length >= 3) {
      socket.emit("join-room", `COUPLE_${clean}`);
    }
  };

  const sendOfflinePartnerAlert = (customMsg?: string) => {
    const msg = (customMsg || quickAlertMsg).trim();
    if (!msg) return;
    const channel = `COUPLE_${coupleCodeRef.current || "SAATH26"}`;
    const activeRoom = roomIdRef.current || inputRoom.trim().toUpperCase() || "";

    socket?.emit("send-nudge", {
      roomId: channel,
      message: msg,
      inviteRoom: activeRoom,
    });
    socket?.emit("send-message", {
      roomId: channel,
      offlineAlertText: msg,
      inviteRoom: activeRoom,
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    });

    showToast("Partner ke phone par notification bhej diya gaya!");
  };

  // Clear Partner Screen cleanly & notify user when partner cuts screen share
  const clearRemoteScreenView = (notifyCut = false) => {
    if (remoteScreenStreamRef.current) {
      remoteScreenStreamRef.current.getTracks().forEach((t) => t.stop());
      remoteScreenStreamRef.current = null;
    }
    if (remoteScreenRef.current) {
      remoteScreenRef.current.srcObject = null;
    }
    screenPeerRef.current?.close();
    screenPeerRef.current = null;

    setPartnerScreenActive((wasActive) => {
      if (wasActive && notifyCut) {
        setScreenNotice("Partner ne screen share cut kar diya hai.");
        showToast("Partner ne screen share cut kar diya!");
      }
      return false;
    });
  };

  // Socket Connection & Handlers
  useEffect(() => {
    const newSocket = io(SERVER_URL, { transports: ["websocket", "polling"] });
    setSocket(newSocket);

    newSocket.on("connect", () => {
      setConnected(true);
      const savedCouple = localStorage.getItem("saathplay_couple_code") || "SAATH26";
      newSocket.emit("join-room", `COUPLE_${savedCouple}`);
      if (roomIdRef.current && joinedRef.current) {
        roomJoinedAtRef.current = Date.now();
        newSocket.emit("join-room", roomIdRef.current);
      }
    });

    newSocket.on("disconnect", () => setConnected(false));

    newSocket.on("user-joined", (joinedSocketId?: string) => {
      if (!joinedRef.current || !roomIdRef.current) return;
      if (joinedSocketId && joinedSocketId === newSocket.id) return;
      if (Date.now() - roomJoinedAtRef.current < 1200) return;

      markPartnerPresent();
      showToast("Tumhara partner room mein aa gaya!");

      const currentMedia = mediaRef.current;
      if (currentMedia.rawUrl && !currentMedia.rawUrl.startsWith("blob:")) {
        newSocket.emit("video-action", {
          roomId: roomIdRef.current,
          type: "change-video",
          currentTime: 0,
          url: currentMedia.rawUrl,
        });
        newSocket.emit("send-message", {
          roomId: roomIdRef.current,
          syncMediaUrl: currentMedia.rawUrl,
          time: "",
        });
      }

      if (localVideoStreamRef.current) {
        startLiveVideoBroadcast(newSocket, roomIdRef.current, localVideoStreamRef.current);
        showToast("Ab tumhara video partner ke screen par live dikh raha hai!");
      }

      if (localScreenStreamRef.current) {
        startScreenBroadcast(newSocket, roomIdRef.current, localScreenStreamRef.current);
      }
    });

    // Two-Way Video & Music Sync Handler
    newSocket.on("video-action", (data: { type: string; currentTime: number; url?: string }) => {
      if (!joinedRef.current) return;
      markPartnerPresent();

      if (data.type === "screen-stopped") {
        clearRemoteScreenView(true);
        return;
      }

      if (data.type.startsWith("music-")) {
        const audio = audioRef.current;
        isRemoteMusicAction.current = true;
        if (data.type === "music-load" && data.url) {
          setMusicUrl(data.url);
          setShowMusicBar(true);
          showToast("Partner ne saath sunne ke liye music lagaya!");
        } else if (audio) {
          if (data.type === "music-play") {
            if (Math.abs(audio.currentTime - data.currentTime) > 1) audio.currentTime = data.currentTime;
            audio.play().catch(() => {});
          } else if (data.type === "music-pause") {
            audio.currentTime = data.currentTime;
            audio.pause();
          } else if (data.type === "music-seek") {
            audio.currentTime = data.currentTime;
          }
        }
        setTimeout(() => {
          isRemoteMusicAction.current = false;
        }, 400);
        return;
      }

      isRemoteAction.current = true;

      if (data.type === "change-video" && data.url) {
        resetMovieWebRTC();
        const parsed = parseMediaUrl(data.url);
        setMedia(parsed);
        showToast("Partner ne naya video lagaya hai!");
      } else if (mediaRef.current.kind === "youtube" && ytPlayerRef.current) {
        const player = ytPlayerRef.current;
        if (data.type === "play") {
          if (typeof player.getCurrentTime === "function" && Math.abs((player.getCurrentTime() || 0) - data.currentTime) > 1.5) {
            player.seekTo(data.currentTime, true);
          }
          player.playVideo?.();
        } else if (data.type === "pause") {
          if (typeof player.seekTo === "function" && data.currentTime > 0) {
            player.seekTo(data.currentTime, true);
          }
          player.pauseVideo?.();
        } else if (data.type === "seek") {
          player.seekTo?.(data.currentTime, true);
          lastYtTimeRef.current = data.currentTime;
        }
      } else if (mediaRef.current.kind === "video") {
        const video = videoRef.current;
        if (video) {
          if (data.type === "play") {
            if (!video.srcObject && Math.abs(video.currentTime - data.currentTime) > 0.8) {
              video.currentTime = data.currentTime;
            }
            video.play().catch(() => {});
          } else if (data.type === "pause") {
            if (!video.srcObject) {
              video.currentTime = data.currentTime;
            }
            video.pause();
          } else if (data.type === "seek") {
            if (!video.srcObject) {
              video.currentTime = data.currentTime;
            }
          }
        }
      }

      setTimeout(() => {
        isRemoteAction.current = false;
      }, 650);
    });

    // WebRTC Signaling
    newSocket.on(
      "webrtc-offer",
      async (payload: { offer: RTCSessionDescriptionInit; channel?: string } | RTCSessionDescriptionInit) => {
        if (!joinedRef.current) return;
        markPartnerPresent();

        const offer = "offer" in payload ? payload.offer : payload;
        const channel = "channel" in payload && payload.channel ? payload.channel : "screen";

        if (channel === "video") {
          localVideoStreamRef.current?.getTracks().forEach((t) => t.stop());
          localVideoStreamRef.current = null;
          setIsStreamingLocal(false);
        }

        const pc = setupPeer(newSocket, roomIdRef.current, channel);

        if (channel === "call") {
          try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
            localCallStreamRef.current = stream;
            setCallMode("video");
            if (localCallVideoRef.current) localCallVideoRef.current.srcObject = stream;
            stream.getTracks().forEach((track) => pc.addTrack(track, stream));
          } catch {
            try {
              const audioOnly = await navigator.mediaDevices.getUserMedia({ audio: true });
              localCallStreamRef.current = audioOnly;
              setCallMode("audio");
              audioOnly.getTracks().forEach((track) => pc.addTrack(track, audioOnly));
            } catch {
              showToast("Call ke liye Mic/Camera permission allow karo.");
            }
          }
        }

        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        newSocket.emit("webrtc-answer", { roomId: roomIdRef.current, answer, channel });
      }
    );

    newSocket.on(
      "webrtc-answer",
      async (payload: { answer: RTCSessionDescriptionInit; channel?: string } | RTCSessionDescriptionInit) => {
        const answer = "answer" in payload ? payload.answer : payload;
        const channel = "channel" in payload && payload.channel ? payload.channel : "screen";
        const targetPeer =
          channel === "video"
            ? videoPeerRef.current
            : channel === "call"
            ? callPeerRef.current
            : screenPeerRef.current;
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
        const targetPeer =
          channel === "video"
            ? videoPeerRef.current
            : channel === "call"
            ? callPeerRef.current
            : screenPeerRef.current;
        if (targetPeer && candidate) {
          await targetPeer.addIceCandidate(new RTCIceCandidate(candidate as RTCIceCandidateInit)).catch(() => {});
        }
      }
    );

    // Silent Nudge + System Phone Notification
    newSocket.on("receive-nudge", (data: { message: string; inviteRoom?: string }) => {
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        navigator.vibrate([250, 100, 250, 100, 300]);
      }
      const alertText = data.message || "Partner ne tumhe yaad kiya! ❤️";
      showToast(alertText);
      triggerSystemNotification(
        "SaathPlay ❤️ Partner Alert",
        data.inviteRoom ? `${alertText} (Room: ${data.inviteRoom})` : alertText,
        data.inviteRoom
      );
      if (data.inviteRoom && !roomIdRef.current) {
        setInputRoom(data.inviteRoom);
      }
    });

    // Chat, Media Sync Backup, Screen Stop Backup, Snaps, Voice Notes & Reactions
    newSocket.on(
      "receive-message",
      (
        data: Omit<ChatMessage, "sender"> & {
          reactionTargetId?: string;
          emoji?: string;
          syncMediaUrl?: string;
          offlineAlertText?: string;
          inviteRoom?: string;
          screenStopped?: boolean;
        }
      ) => {
        if (data.screenStopped) {
          clearRemoteScreenView(true);
          return;
        }

        if (data.offlineAlertText) {
          if (data.inviteRoom && !roomIdRef.current) {
            setInputRoom(data.inviteRoom);
          }
          return;
        }

        if (!joinedRef.current) return;
        markPartnerPresent();

        if (data.syncMediaUrl) {
          if (mediaRef.current.rawUrl !== data.syncMediaUrl) {
            resetMovieWebRTC();
            setMedia(parseMediaUrl(data.syncMediaUrl));
            showToast("Partner ne naya video lagaya hai!");
          }
          return;
        }

        if (data.reactionTargetId && data.emoji) {
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === data.reactionTargetId
                ? {
                    ...msg,
                    reactions: Array.from(new Set([...(msg.reactions || []), data.emoji!])),
                  }
                : msg
            )
          );
          showToast(`Partner ne react kiya ${data.emoji}`);
          return;
        }

        const msgId = data.id || `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        setMessages((prev) => [...prev, { ...data, id: msgId, sender: "Partner", reactions: [] }]);

        const notifBody = data.isSnap
          ? "Live filter snap bheja hai 📸"
          : data.audio
          ? "Voice note bheja hai 🎤"
          : data.image
          ? "Photo bheji hai 🖼️"
          : data.text || "Naya message aaya hai ❤️";

        triggerSystemNotification("SaathPlay • Partner", notifBody, roomIdRef.current);

        if (data.isSnap) showToast("Partner ne live filter snap bheja!");
        else if (data.audio) showToast("Partner ne voice note bheja!");
      }
    );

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
        sock.emit("webrtc-ice", { roomId: activeRoom, candidate: event.candidate, channel });
      }
    };

    pc.onconnectionstatechange = () => {
      if (
        channel === "screen" &&
        (pc.connectionState === "disconnected" ||
          pc.connectionState === "failed" ||
          pc.connectionState === "closed")
      ) {
        clearRemoteScreenView(true);
      }
    };

    pc.ontrack = (event) => {
      if (channel === "video") {
        markPartnerPresent();
        setMedia({ kind: "video", src: "", rawUrl: "" });
        setIsStreamingLocal(false);
        setReceivingLiveVideo(true);
        if (videoRef.current) {
          videoRef.current.srcObject = event.streams[0];
          videoRef.current.play().catch(() => {});
        }
        showToast("Partner apna gallery video live dikha raha hai!");
      } else if (channel === "call") {
        setPartnerInCall(true);
        if (remoteCallVideoRef.current) {
          remoteCallVideoRef.current.srcObject = event.streams[0];
          remoteCallVideoRef.current.play().catch(() => {});
        }
        showToast("Partner call par jud gaya hai!");
      } else {
        const incomingStream = event.streams[0];
        remoteScreenStreamRef.current = incomingStream;
        setPartnerScreenActive(true);
        if (remoteScreenRef.current) {
          remoteScreenRef.current.srcObject = incomingStream;
          remoteScreenRef.current.play().catch(() => {});
        }
        incomingStream.getTracks().forEach((track) => {
          track.onended = () => clearRemoteScreenView(true);
        });
        showToast("Partner ne apni screen share ki hai!");
      }
    };

    if (channel === "video") {
      videoPeerRef.current?.close();
      videoPeerRef.current = pc;
    } else if (channel === "call") {
      callPeerRef.current?.close();
      callPeerRef.current = pc;
    } else {
      screenPeerRef.current?.close();
      screenPeerRef.current = pc;
    }

    return pc;
  };

  const startLiveVideoBroadcast = async (sock: Socket, activeRoom: string, stream: MediaStream) => {
    const pc = setupPeer(sock, activeRoom, "video");
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    sock.emit("webrtc-offer", { roomId: activeRoom, offer, channel: "video" });
  };

  const startScreenBroadcast = async (sock: Socket, activeRoom: string, stream: MediaStream) => {
    const pc = setupPeer(sock, activeRoom, "screen");
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    sock.emit("webrtc-offer", { roomId: activeRoom, offer, channel: "screen" });
  };

  const startCall = async (mode: "audio" | "video") => {
    if (!socket || !roomIdRef.current) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: mode === "video",
      });
      localCallStreamRef.current = stream;
      setCallMode(mode);
      setMicMuted(false);
      setCamOff(mode === "audio");

      if (mode === "video" && localCallVideoRef.current) {
        localCallVideoRef.current.srcObject = stream;
      }

      const pc = setupPeer(socket, roomIdRef.current, "call");
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit("webrtc-offer", { roomId: roomIdRef.current, offer, channel: "call" });
      showToast(mode === "video" ? "Video Call connect ho rahi hai..." : "Voice Call connect ho rahi hai...");
    } catch {
      showToast("Camera/Mic permission allow karo.");
    }
  };

  const toggleMic = () => {
    const stream = localCallStreamRef.current;
    if (!stream) return;
    stream.getAudioTracks().forEach((t) => (t.enabled = !t.enabled));
    setMicMuted((prev) => !prev);
  };

  const toggleCam = () => {
    const stream = localCallStreamRef.current;
    if (!stream) return;
    stream.getVideoTracks().forEach((t) => (t.enabled = !t.enabled));
    setCamOff((prev) => !prev);
  };

  const endCall = () => {
    localCallStreamRef.current?.getTracks().forEach((t) => t.stop());
    localCallStreamRef.current = null;
    callPeerRef.current?.close();
    callPeerRef.current = null;
    setCallMode("none");
    setPartnerInCall(false);
    showToast("Call disconnect ho gayi.");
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
    setPartnerJoined(false);
    partnerJoinedRef.current = false;
    setPartnerStatus("Partner ka intezar...");
    roomJoinedAtRef.current = Date.now();
    joinedRef.current = true;
    setJoined(true);
    socket?.emit("join-room", code);
  };

  const joinRoom = () => {
    const code = inputRoom.trim().toUpperCase();
    if (!code) return;
    setRoomId(code);
    roomIdRef.current = code;
    setPartnerJoined(true);
    partnerJoinedRef.current = true;
    roomJoinedAtRef.current = Date.now();
    joinedRef.current = true;
    setJoined(true);
    socket?.emit("join-room", code);
    setPartnerStatus("Room se jud gaye!");
  };

  const copyRoomCode = () => {
    navigator.clipboard.writeText(roomId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const emitVideoEvent = (type: string, extraUrl?: string) => {
    if (isRemoteAction.current || !socket || !roomId) return;
    const currentTime = videoRef.current?.currentTime || 0;
    socket.emit("video-action", { roomId, type, currentTime, url: extraUrl });
  };

  const handleLoadNewVideo = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = urlInput.trim();
    if (!cleanUrl) return;

    resetMovieWebRTC();
    const parsed = parseMediaUrl(cleanUrl);
    setMedia(parsed);

    if (socket && roomId) {
      socket.emit("video-action", { roomId, type: "change-video", currentTime: 0, url: cleanUrl });
      socket.emit("send-message", { roomId, syncMediaUrl: cleanUrl, time: "" });
    }
    setUrlInput("");
  };

  const handleLocalVideoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !socket) return;

    e.target.value = "";

    resetMovieWebRTC();
    const localBlob = URL.createObjectURL(file);
    setMedia({ kind: "video", src: localBlob, rawUrl: localBlob });

    const vidEl = videoRef.current as (HTMLVideoElement & {
      captureStream?: () => MediaStream;
      mozCaptureStream?: () => MediaStream;
    }) | null;

    if (!vidEl) return;

    vidEl.srcObject = null;
    vidEl.src = localBlob;

    vidEl.onloadeddata = async () => {
      try {
        await vidEl.play().catch(() => {});
        const stream = vidEl.captureStream
          ? vidEl.captureStream()
          : vidEl.mozCaptureStream
          ? vidEl.mozCaptureStream()
          : null;

        if (stream) {
          localVideoStreamRef.current = stream;
          setIsStreamingLocal(true);

          if (roomIdRef.current) {
            await startLiveVideoBroadcast(socket, roomIdRef.current, stream);
            if (partnerJoinedRef.current) {
              showToast("Gallery video seedha partner ke screen par live chal raha hai!");
            } else {
              showToast("Video ready! Partner abhi room mein nahi hai — join hote hi live dikhega.");
            }
          }
        }
      } catch {
        showToast("Video Play dabao.");
      }
    };
  };

  const handleLoadMusic = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = musicInput.trim();
    if (!clean) return;
    setMusicUrl(clean);
    setMusicInput("");
    socket?.emit("video-action", { roomId, type: "music-load", currentTime: 0, url: clean });
  };

  const handleLocalMusicFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      setMusicUrl(dataUrl);
      socket?.emit("video-action", { roomId, type: "music-load", currentTime: 0, url: dataUrl });
    };
    reader.readAsDataURL(file);
  };

  const emitMusicEvent = (type: string) => {
    if (isRemoteMusicAction.current || !socket || !roomId) return;
    const currentTime = audioRef.current?.currentTime || 0;
    socket.emit("video-action", { roomId, type, currentTime });
  };

  // Start Screen Share (Visible immediately to partner + shows your live preview)
  const startScreenShare = async () => {
    try {
      if (!socket) return;
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      localScreenStreamRef.current = stream;
      setIsSharingScreen(true);

      await startScreenBroadcast(socket, roomIdRef.current, stream);
      showToast("Tumhari screen ab partner ko live dikh rahi hai!");

      stream.getTracks().forEach((track) => {
        track.onended = () => stopScreenShare();
      });
    } catch {
      showToast("Screen share cancel ya unsupported hai.");
    }
  };

  // Cut Screen Share & immediately tell partner's screen to hide it
  const stopScreenShare = () => {
    localScreenStreamRef.current?.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    localScreenStreamRef.current = null;
    if (localScreenPreviewRef.current) {
      localScreenPreviewRef.current.srcObject = null;
    }
    screenPeerRef.current?.close();
    screenPeerRef.current = null;
    setIsSharingScreen(false);
    setScreenNotice("Tumne screen share cut kar diya hai.");

    if (socket && roomIdRef.current) {
      socket.emit("video-action", {
        roomId: roomIdRef.current,
        type: "screen-stopped",
        currentTime: 0,
      });
      socket.emit("send-message", {
        roomId: roomIdRef.current,
        screenStopped: true,
        time: "",
      });
    }
    showToast("Screen share cut kar diya gaya.");
  };

  const openInstantCamera = async (mode: "user" | "environment" = facingMode) => {
    try {
      cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: mode },
        audio: false,
      });
      cameraStreamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (cameraVideoRef.current) {
          cameraVideoRef.current.srcObject = stream;
          cameraVideoRef.current.play().catch(() => {});
        }
      }, 50);
    } catch {
      showToast("Camera permission allow karo.");
    }
  };

  const flipInstantCamera = () => {
    const next = facingMode === "user" ? "environment" : "user";
    setFacingMode(next);
    openInstantCamera(next);
  };

  const closeInstantCamera = () => {
    cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    cameraStreamRef.current = null;
    setCameraOpen(false);
  };

  const captureAndSendSnap = () => {
    const vid = cameraVideoRef.current;
    if (!vid) return;
    const w = vid.videoWidth || 640;
    const h = vid.videoHeight || 480;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.filter = activeFilter.css;
    if (facingMode === "user") {
      ctx.save();
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(vid, 0, 0, w, h);
      ctx.restore();
    } else {
      ctx.drawImage(vid, 0, 0, w, h);
    }
    ctx.filter = "none";

    if (activeFilter.overlay === "hearts") {
      ctx.font = `${Math.round(w * 0.08)}px sans-serif`;
      ctx.fillText("💖", w * 0.08, h * 0.14);
      ctx.fillText("✨", w * 0.8, h * 0.16);
      ctx.fillText("💕", w * 0.78, h * 0.88);
    } else if (activeFilter.overlay === "loveframe") {
      ctx.strokeStyle = "#f43f5e";
      ctx.lineWidth = Math.round(w * 0.025);
      ctx.strokeRect(12, 12, w - 24, h - 24);
      ctx.fillStyle = "rgba(244, 63, 94, 0.88)";
      ctx.fillRect(24, h - 72, 230, 44);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 20px sans-serif";
      ctx.fillText("❤️ SaathPlay Live", 40, h - 43);
    }

    const base64 = canvas.toDataURL("image/jpeg", 0.82);
    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const msgId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    socket?.emit("send-message", {
      id: msgId,
      roomId,
      image: base64,
      isSnap: true,
      filterName: activeFilter.name,
      time,
    });
    setMessages((prev) => [
      ...prev,
      {
        id: msgId,
        sender: "You",
        image: base64,
        isSnap: true,
        filterName: activeFilter.name,
        reactions: [],
        time,
      },
    ]);
    closeInstantCamera();
    showToast(`${activeFilter.name} snap partner ko bhej diya!`);
  };

  const toggleVoiceRecording = async () => {
    if (isRecordingVoice && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecordingVoice(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        const reader = new FileReader();
        reader.onload = () => {
          const base64 = reader.result as string;
          const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          const msgId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          socket?.emit("send-message", { id: msgId, roomId, audio: base64, time });
          setMessages((prev) => [...prev, { id: msgId, sender: "You", audio: base64, reactions: [], time }]);
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingVoice(true);
      showToast("Voice note record ho raha hai... dubara dabao bhejne ke liye");
    } catch {
      showToast("Mic permission allow karo.");
    }
  };

  const handleReactToMessage = (targetId: string, emoji: string) => {
    setMessages((prev) =>
      prev.map((msg) =>
        msg.id === targetId
          ? { ...msg, reactions: Array.from(new Set([...(msg.reactions || []), emoji])) }
          : msg
      )
    );
    socket?.emit("send-message", {
      roomId,
      reactionTargetId: targetId,
      emoji,
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    });
    setActiveReactionMsgId(null);
  };

  const sendNudge = (msg: string) => {
    if (roomId) {
      socket?.emit("send-nudge", { roomId, message: msg, inviteRoom: roomId });
    }
    const channel = `COUPLE_${coupleCodeRef.current || "SAATH26"}`;
    socket?.emit("send-nudge", { roomId: channel, message: msg, inviteRoom: roomId });
    showToast("Partner ke phone par notification bhej diya!");
  };

  const sendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const msgId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    socket?.emit("send-message", { id: msgId, roomId, text: chatText, time });
    setMessages((prev) => [...prev, { id: msgId, sender: "You", text: chatText, reactions: [], time }]);
    setChatText("");
  };

  const handlePhotoShare = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = reader.result as string;
      const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const msgId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      socket?.emit("send-message", { id: msgId, roomId, image: base64, time });
      setMessages((prev) => [...prev, { id: msgId, sender: "You", image: base64, reactions: [], time }]);
    };
    reader.readAsDataURL(file);
  };

  const handleChatVideoShare = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      showToast("Chat video 15MB se chota rakho (badi movie upar Live Dikhao se chalao).");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = reader.result as string;
      const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const msgId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      socket?.emit("send-message", { id: msgId, roomId, video: base64, time });
      setMessages((prev) => [...prev, { id: msgId, sender: "You", video: base64, reactions: [], time }]);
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

      {/* Instant Camera Modal with Snapchat-style Filters */}
      {cameraOpen && (
        <div className="fixed inset-0 z-50 bg-black/95 flex flex-col items-center justify-center p-4">
          <div className="w-full max-w-md bg-neutral-900 rounded-2xl overflow-hidden border border-neutral-800">
            <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-800">
              <span className="text-sm font-semibold flex items-center gap-2">
                <Camera className="w-4 h-4 text-rose-500" />
                Live Snap • <span className="text-rose-400">{activeFilter.name}</span>
              </span>
              <button onClick={closeInstantCamera} className="p-1.5 rounded-lg bg-neutral-800">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative w-full aspect-[3/4] bg-black overflow-hidden">
              <video
                ref={cameraVideoRef}
                autoPlay
                playsInline
                muted
                style={{
                  filter: activeFilter.css,
                  transform: facingMode === "user" ? "scaleX(-1)" : "none",
                }}
                className="w-full h-full object-cover"
              />

              {activeFilter.overlay === "hearts" && (
                <div className="pointer-events-none absolute inset-0">
                  <span className="absolute top-5 left-5 text-3xl animate-bounce">💖</span>
                  <span className="absolute top-7 right-6 text-2xl animate-pulse">✨</span>
                  <span className="absolute bottom-6 right-6 text-3xl animate-bounce">💕</span>
                </div>
              )}

              {activeFilter.overlay === "loveframe" && (
                <div className="pointer-events-none absolute inset-3 border-4 border-rose-500 rounded-xl flex items-end p-3">
                  <span className="bg-rose-600/90 text-white text-xs font-bold px-3 py-1 rounded-full">
                    ❤️ SaathPlay Live
                  </span>
                </div>
              )}
            </div>

            <div className="px-3 pt-3 flex items-center gap-2 overflow-x-auto bg-neutral-900">
              {CAMERA_FILTERS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => setSelectedFilterId(f.id)}
                  className={`px-3 py-1.5 rounded-full text-xs whitespace-nowrap transition ${
                    selectedFilterId === f.id
                      ? "bg-rose-600 text-white font-semibold"
                      : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                  }`}
                >
                  {f.name}
                </button>
              ))}
            </div>

            <div className="p-4 flex items-center justify-around bg-neutral-900">
              <button
                onClick={flipInstantCamera}
                className="p-3 rounded-full bg-neutral-800 hover:bg-neutral-700"
                title="Camera Flip"
              >
                <SwitchCamera className="w-5 h-5" />
              </button>
              <button
                onClick={captureAndSendSnap}
                className="px-6 py-3 rounded-full bg-rose-600 hover:bg-rose-500 font-medium text-sm flex items-center gap-2"
              >
                <Camera className="w-4 h-4" />
                Click & Send
              </button>
            </div>
          </div>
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

        <div className="flex items-center gap-2">
          <button
            onClick={enablePhoneNotifications}
            className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full transition ${
              notifEnabled
                ? "bg-emerald-600/20 text-emerald-300 border border-emerald-500/30"
                : "bg-rose-600/20 text-rose-300 border border-rose-500/40 animate-pulse"
            }`}
          >
            {notifEnabled ? <BellRing className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
            <span>{notifEnabled ? "Alerts ON" : "Enable Alerts"}</span>
          </button>

          <div className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full bg-neutral-800">
            {connected ? (
              <>
                <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-emerald-400">Live</span>
              </>
            ) : (
              <>
                <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                <span className="text-amber-400">...</span>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Lobby */}
      {!joined ? (
        <main className="max-w-md mx-auto px-5 py-10 space-y-6">
          <div className="text-center space-y-2">
            <h2 className="text-2xl font-semibold">Ek Saath Dekho, Kahin Se Bhi</h2>
            <p className="text-sm text-neutral-400">
              Movies, YouTube, Music, Video Call, Voice Call aur Filter Snaps — sab ek private room mein.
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

          {/* Always-On Partner Alert / Message Box */}
          <div className="bg-neutral-900 border border-rose-500/30 rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold flex items-center gap-2 text-rose-300">
                <BellRing className="w-4 h-4 text-rose-500" />
                Partner ko Direct Notification Bhejo
              </h3>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-neutral-400">Couple ID:</span>
                <input
                  type="text"
                  value={coupleCode}
                  onChange={(e) => handleSaveCoupleCode(e.target.value)}
                  className="w-20 px-2 py-0.5 rounded bg-neutral-950 border border-neutral-700 text-xs font-mono text-center text-rose-400 uppercase"
                />
              </div>
            </div>
            <p className="text-xs text-neutral-400">
              Partner room mein na bhi ho tab bhi uske phone par turant notification aur vibration jayegi:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {["Miss You ❤️", "SaathPlay par aao!", "Movie dekhein? 🎬", "Free ho toh call karo 📞"].map(
                (preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => sendOfflinePartnerAlert(preset)}
                    className="px-2.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-rose-600/30 text-xs transition"
                  >
                    {preset}
                  </button>
                )
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Apna message likho..."
                value={quickAlertMsg}
                onChange={(e) => setQuickAlertMsg(e.target.value)}
                className="flex-1 px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-xs focus:outline-none focus:border-rose-500"
              />
              <button
                type="button"
                onClick={() => sendOfflinePartnerAlert()}
                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-medium flex items-center gap-1"
              >
                <Send className="w-3.5 h-3.5" />
                Notify
              </button>
            </div>
          </div>
        </main>
      ) : (
        /* Room Screen */
        <main className="max-w-5xl mx-auto p-4 md:p-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-4">
            {/* Room Bar + Call Controls */}
            <div className="bg-neutral-900 border border-neutral-800 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="text-xs text-neutral-400">Room:</span>
                <span className="font-mono font-bold text-rose-400 tracking-wider text-base">{roomId}</span>
                <button
                  onClick={copyRoomCode}
                  className="p-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300"
                >
                  {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>

              <div className="flex items-center gap-2">
                {callMode === "none" ? (
                  <>
                    <button
                      onClick={() => startCall("audio")}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-medium flex items-center gap-1.5"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      Voice Call
                    </button>
                    <button
                      onClick={() => startCall("video")}
                      className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium flex items-center gap-1.5"
                    >
                      <Video className="w-3.5 h-3.5" />
                      Video Call
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={toggleMic}
                      className={`p-2 rounded-xl text-xs ${
                        micMuted ? "bg-amber-600 text-white" : "bg-neutral-800 text-neutral-200"
                      }`}
                    >
                      {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    </button>
                    {callMode === "video" && (
                      <button
                        onClick={toggleCam}
                        className={`p-2 rounded-xl text-xs ${
                          camOff ? "bg-amber-600 text-white" : "bg-neutral-800 text-neutral-200"
                        }`}
                      >
                        {camOff ? <VideoOff className="w-4 h-4" /> : <Video className="w-4 h-4" />}
                      </button>
                    )}
                    <button
                      onClick={endCall}
                      className="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-medium flex items-center gap-1"
                    >
                      <PhoneOff className="w-3.5 h-3.5" />
                      End
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Active Live Voice/Video Call Strip */}
            {callMode !== "none" && (
              <div className="bg-neutral-900 border border-rose-500/30 rounded-2xl p-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="relative w-24 h-16 rounded-xl overflow-hidden bg-neutral-950 border border-neutral-800">
                    <video
                      ref={remoteCallVideoRef}
                      autoPlay
                      playsInline
                      className="w-full h-full object-cover"
                    />
                    {!partnerInCall && (
                      <span className="absolute inset-0 flex items-center justify-center text-[10px] text-neutral-400">
                        Partner...
                      </span>
                    )}
                  </div>
                  <div className="relative w-20 h-16 rounded-xl overflow-hidden bg-neutral-950 border border-neutral-800">
                    <video
                      ref={localCallVideoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute bottom-1 left-1 text-[9px] bg-black/60 px-1 rounded">You</span>
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-xs text-emerald-400 font-medium flex items-center justify-end gap-1">
                    <Radio className="w-3.5 h-3.5 animate-pulse" />
                    {callMode === "video" ? "Live VC Active" : "Voice Call Active"}
                  </span>
                  <p className="text-[11px] text-neutral-400 mt-0.5">Movie ke saath baat chalu hai</p>
                </div>
              </div>
            )}

            {/* Main Video / YouTube / Web Player */}
            <div className="bg-black rounded-2xl overflow-hidden border border-neutral-800 shadow-xl">
              {media.kind === "youtube" && (
                <div
                  ref={ytHostRef}
                  className="w-full aspect-video bg-black [&>iframe]:w-full [&>iframe]:h-full [&>iframe]:border-0"
                />
              )}

              {media.kind === "iframe" && (
                <iframe
                  key={media.src}
                  src={media.src}
                  allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
                  allowFullScreen
                  className="w-full aspect-video bg-black border-0"
                />
              )}

              <video
                ref={videoRef}
                src={receivingLiveVideo || media.kind !== "video" ? undefined : media.src}
                controls
                playsInline
                onPlay={() => emitVideoEvent("play")}
                onPause={() => emitVideoEvent("pause")}
                onSeeked={() => emitVideoEvent("seek")}
                className={`w-full aspect-video bg-black ${media.kind === "video" ? "block" : "hidden"}`}
              />
            </div>

            {/* Video Link & Action Controls */}
            <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-4 space-y-3">
              <form onSubmit={handleLoadNewVideo} className="flex gap-2">
                <input
                  type="text"
                  placeholder="YouTube, Vimeo, Drive, MP4 ya kisi bhi app/site ka video link..."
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

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <label className="cursor-pointer px-3.5 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-rose-300 text-xs font-medium flex items-center gap-1.5">
                  <Play className="w-3.5 h-3.5 text-rose-400" />
                  Gallery Movie Live Dikhao
                  <input type="file" accept="video/*" onChange={handleLocalVideoFile} className="hidden" />
                </label>

                <button
                  onClick={() => setShowMusicBar((p) => !p)}
                  className="px-3.5 py-2 rounded-xl bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/40 text-purple-300 text-xs font-medium flex items-center gap-1.5"
                >
                  <Music className="w-3.5 h-3.5" />
                  Together Music
                </button>

                {!isSharingScreen ? (
                  <button
                    onClick={startScreenShare}
                    className="px-3.5 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs font-medium flex items-center gap-1.5"
                  >
                    <Monitor className="w-3.5 h-3.5 text-sky-400" />
                    Screen Share
                  </button>
                ) : (
                  <button
                    onClick={stopScreenShare}
                    className="px-3.5 py-2 rounded-xl bg-red-600 text-white text-xs font-medium flex items-center gap-1.5 animate-pulse"
                  >
                    <PhoneOff className="w-3.5 h-3.5" />
                    Stop Screen Share
                  </button>
                )}
              </div>

              {showMusicBar && (
                <div className="pt-3 border-t border-neutral-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-purple-300 flex items-center gap-1.5">
                      <Music className="w-3.5 h-3.5" />
                      Saath Mein Music Suno (Synced)
                    </span>
                    <label className="cursor-pointer text-xs px-2.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300">
                      Phone se Song Chuno
                      <input type="file" accept="audio/*" onChange={handleLocalMusicFile} className="hidden" />
                    </label>
                  </div>
                  <form onSubmit={handleLoadMusic} className="flex gap-2">
                    <input
                      type="text"
                      placeholder="MP3 / Audio link paste karo..."
                      value={musicInput}
                      onChange={(e) => setMusicInput(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-xs focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="px-3 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-xs font-medium"
                    >
                      Play
                    </button>
                  </form>
                  {musicUrl && (
                    <audio
                      ref={audioRef}
                      src={musicUrl}
                      controls
                      autoPlay
                      onPlay={() => emitMusicEvent("music-play")}
                      onPause={() => emitMusicEvent("music-pause")}
                      onSeeked={() => emitMusicEvent("music-seek")}
                      className="w-full h-9"
                    />
                  )}
                </div>
              )}
            </div>

            {/* Live Screen Share Box (Shows Partner's Screen OR Your Own Live Screen Preview) */}
            <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-3">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs text-neutral-400 flex items-center gap-1.5">
                  <Monitor className="w-3.5 h-3.5 text-sky-400" />
                  Partner Status: {partnerStatus}
                </p>
                {(partnerScreenActive || isSharingScreen) && (
                  <span className="text-[11px] bg-sky-500/20 text-sky-300 px-2 py-0.5 rounded-full flex items-center gap-1">
                    <Radio className="w-3 h-3 animate-pulse" />
                    {partnerScreenActive ? "Partner Live Screen" : "Tumhari Screen Live Hai"}
                  </span>
                )}
              </div>

              {partnerScreenActive ? (
                <video
                  ref={remoteScreenRef}
                  autoPlay
                  playsInline
                  muted
                  controls
                  className="w-full max-h-72 rounded-xl bg-black object-contain border border-sky-500/40"
                />
              ) : isSharingScreen ? (
                <video
                  ref={localScreenPreviewRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full max-h-56 rounded-xl bg-black object-contain border border-sky-500/30"
                />
              ) : (
                <div className="w-full py-6 rounded-xl bg-neutral-950 border border-dashed border-neutral-800 text-center text-xs text-neutral-500">
                  {screenNotice}
                </div>
              )}
            </div>
          </div>

          {/* Right Column */}
          <div className="space-y-4">
            <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-4 space-y-3">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <Heart className="w-4 h-4 text-rose-500 fill-rose-500" />
                Partner Phone Notification Alerts
              </h3>
              <p className="text-[11px] text-neutral-400">
                Partner room mein na bhi ho tab bhi uske phone par alert jayega:
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => sendNudge("Miss you! ❤️")}
                  className="py-2 px-3 rounded-xl bg-neutral-800 hover:bg-rose-600/20 text-xs transition"
                >
                  Miss You ❤️
                </button>
                <button
                  onClick={() => sendNudge("SaathPlay par aao, video dekhein!")}
                  className="py-2 px-3 rounded-xl bg-neutral-800 hover:bg-rose-600/20 text-xs transition"
                >
                  Room Mein Aao
                </button>
                <button
                  onClick={() => sendNudge("Ek minute ruko!")}
                  className="py-2 px-3 rounded-xl bg-neutral-800 hover:bg-rose-600/20 text-xs transition"
                >
                  1 Min Ruko
                </button>
                <button
                  onClick={() => sendNudge("Free ho toh call par aao 📞")}
                  className="py-2 px-3 rounded-xl bg-neutral-800 hover:bg-rose-600/20 text-xs transition"
                >
                  Call Par Aao
                </button>
              </div>
            </div>

            {/* Chat, Snaps, Voice Notes & Reactions */}
            <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-4 flex flex-col h-[460px]">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold">Chat, Snaps & Voice Notes</h3>
                <button
                  onClick={() => openInstantCamera()}
                  className="px-2.5 py-1.5 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-rose-300 text-xs font-medium flex items-center gap-1"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Filter Snap
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-3 pr-1">
                {messages.length === 0 && (
                  <p className="text-xs text-neutral-500 text-center mt-12">
                    Message, voice note, video ya filter snap bhejo...
                  </p>
                )}
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex flex-col max-w-[86%] ${
                      m.sender === "You" ? "ml-auto items-end" : "items-start"
                    }`}
                  >
                    <div
                      className={`p-2.5 rounded-2xl text-xs w-full ${
                        m.sender === "You"
                          ? "bg-rose-600 text-white"
                          : "bg-neutral-800 text-neutral-200"
                      }`}
                    >
                      {m.isSnap && (
                        <span className="inline-block text-[10px] uppercase tracking-wider bg-black/30 px-2 py-0.5 rounded mb-1">
                          Snap • {m.filterName || "Live"}
                        </span>
                      )}
                      {m.image && (
                        <img src={m.image} alt="Shared" className="rounded-lg mb-1 max-h-48 w-full object-cover" />
                      )}
                      {m.video && (
                        <video src={m.video} controls playsInline className="rounded-lg mb-1 max-h-48 w-full" />
                      )}
                      {m.audio && (
                        <audio src={m.audio} controls className="h-8 max-w-[210px] my-1" />
                      )}
                      {m.text && <p>{m.text}</p>}

                      <div className="flex items-center justify-between gap-2 mt-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setActiveReactionMsgId((prev) => (prev === m.id ? null : m.id))
                          }
                          className="text-[11px] opacity-80 hover:opacity-100 bg-black/20 px-2 py-0.5 rounded-full"
                        >
                          + React
                        </button>
                        <span className="text-[10px] opacity-75">{m.time}</span>
                      </div>
                    </div>

                    {activeReactionMsgId === m.id && (
                      <div className="flex items-center gap-1.5 bg-neutral-950 border border-neutral-700 px-2.5 py-1.5 rounded-full shadow-lg mt-1 z-10">
                        {QUICK_REACTIONS.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => handleReactToMessage(m.id, emoji)}
                            className="text-base hover:scale-125 transition"
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    )}

                    {m.reactions && m.reactions.length > 0 && (
                      <div className="flex items-center gap-1 bg-neutral-900 border border-neutral-700 px-2 py-0.5 rounded-full -mt-1.5 shadow text-xs">
                        {m.reactions.map((r, idx) => (
                          <span key={idx}>{r}</span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <form onSubmit={sendChat} className="flex items-center gap-1.5 pt-3 border-t border-neutral-800 mt-2">
                <button
                  type="button"
                  onClick={() => openInstantCamera()}
                  title="Filter Camera Snap"
                  className="p-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-rose-400"
                >
                  <Camera className="w-4 h-4" />
                </button>

                <label
                  title="Photo Bhejo"
                  className="cursor-pointer p-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300"
                >
                  <ImageIcon className="w-4 h-4" />
                  <input type="file" accept="image/*" onChange={handlePhotoShare} className="hidden" />
                </label>

                <label
                  title="Video Bhejo"
                  className="cursor-pointer p-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300"
                >
                  <Film className="w-4 h-4" />
                  <input type="file" accept="video/*" onChange={handleChatVideoShare} className="hidden" />
                </label>

                <button
                  type="button"
                  onClick={toggleVoiceRecording}
                  title="Voice Note Record Karo"
                  className={`p-2 rounded-xl transition ${
                    isRecordingVoice
                      ? "bg-red-600 text-white animate-pulse"
                      : "bg-neutral-800 hover:bg-neutral-700 text-emerald-400"
                  }`}
                >
                  <Mic className="w-4 h-4" />
                </button>

                <input
                  type="text"
                  placeholder="Message..."
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-xs focus:outline-none"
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