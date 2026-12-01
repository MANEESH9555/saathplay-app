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
  PhoneIncoming,
  Mic,
  MicOff,
  Camera,
  Music,
  Film,
  X,
  SwitchCamera,
  Bell,
  BellRing,
  MessageSquare,
  Lock,
  UserPlus,
  UserCheck,
  KeyRound,
  LogOut,
  Circle,
  ArrowLeft,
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

interface IncomingCallData {
  offer: RTCSessionDescriptionInit;
  callType: "audio" | "video";
  targetRoom: string;
  callerName?: string;
  fromPrivate?: boolean;
}

interface PrivateAccount {
  userId: string;
  name: string;
  password: string;
}

interface FriendItem {
  userId: string;
  name: string;
  online: boolean;
  inWatchRoom?: boolean;
}

interface FriendRequestItem {
  fromId: string;
  fromName: string;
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

  // Top-level Page Navigation: "home" | "watch" | "private"
  const [activePage, setActivePage] = useState<"home" | "watch" | "private">("home");

  const [roomId, setRoomId] = useState("");
  const [inputRoom, setInputRoom] = useState("");
  const [copied, setCopied] = useState(false);
  const [partnerJoined, setPartnerJoined] = useState(false);
  const [notifEnabled, setNotifEnabled] = useState(false);

  // Private Room Auth, Friends & Requests State
  const [account, setAccount] = useState<PrivateAccount | null>(null);
  const [isLoggedInPrivate, setIsLoggedInPrivate] = useState(false);
  const [authView, setAuthView] = useState<"login" | "register" | "forgot">("register");

  // Clean Auth Form Inputs (Your Name + Password only)
  const [authName, setAuthName] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [resetNewPass, setResetNewPass] = useState("");

  // Friends & Requests
  const [friends, setFriends] = useState<FriendItem[]>([]);
  const [friendRequests, setFriendRequests] = useState<FriendRequestItem[]>([]);
  const [addFriendIdInput, setAddFriendIdInput] = useState("");
  const [selectedFriendId, setSelectedFriendId] = useState<string>("");

  // Private Room Chat State (supports text, photo, video, camera snap, voice note & reactions)
  const [privateMessages, setPrivateMessages] = useState<ChatMessage[]>([]);
  const [privateChatText, setPrivateChatText] = useState("");
  const [activePrivateReactionId, setActivePrivateReactionId] = useState<string | null>(null);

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
  const activePageRef = useRef<"home" | "watch" | "private">("home");
  const roomJoinedAtRef = useRef<number>(0);
  const partnerJoinedRef = useRef(false);
  const accountRef = useRef<PrivateAccount | null>(null);
  const friendsRef = useRef<FriendItem[]>([]);
  const selectedFriendIdRef = useRef<string>("");
  const mediaRef = useRef<ParsedMedia>(media);
  const lastYtTimeRef = useRef<number>(0);

  // WebRTC Refs (Local Movie + Screen Share)
  const videoPeerRef = useRef<RTCPeerConnection | null>(null);
  const localVideoStreamRef = useRef<MediaStream | null>(null);

  const [isSharingScreen, setIsSharingScreen] = useState(false);
  const [partnerScreenActive, setPartnerScreenActive] = useState(false);
  const remoteScreenRef = useRef<HTMLVideoElement | null>(null);
  const remoteScreenStreamRef = useRef<MediaStream | null>(null);
  const localScreenPreviewRef = useRef<HTMLVideoElement | null>(null);
  const screenPeerRef = useRef<RTCPeerConnection | null>(null);
  const localScreenStreamRef = useRef<MediaStream | null>(null);

  // Voice & Video Call State
  const [callMode, setCallMode] = useState<"none" | "audio" | "video">("none");
  const [callStateText, setCallStateText] = useState("");
  const [incomingCall, setIncomingCall] = useState<IncomingCallData | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [partnerInCall, setPartnerInCall] = useState(false);

  const callPeerRef = useRef<RTCPeerConnection | null>(null);
  const activeCallRoomRef = useRef<string>("");
  const localCallStreamRef = useRef<MediaStream | null>(null);
  const remoteCallStreamRef = useRef<MediaStream | null>(null);
  const localCallVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteCallVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteCallAudioRef = useRef<HTMLAudioElement | null>(null);

  // Together Music Player State
  const [musicUrl, setMusicUrl] = useState("");
  const [musicInput, setMusicInput] = useState("");
  const [showMusicBar, setShowMusicBar] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const isRemoteMusicAction = useRef(false);

  // Instant Camera Snap + Filters State (Shared between Watch Room & Private Room)
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraTarget, setCameraTarget] = useState<"watch" | "private">("watch");
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [selectedFilterId, setSelectedFilterId] = useState("glow");
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  // Voice Note Recorder State
  const [isRecordingWatchVoice, setIsRecordingWatchVoice] = useState(false);
  const [isRecordingPrivateVoice, setIsRecordingPrivateVoice] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Toast, Watch Room Chat & Reaction Picker State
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
    activePageRef.current = activePage;
  }, [activePage]);

  useEffect(() => {
    partnerJoinedRef.current = partnerJoined;
  }, [partnerJoined]);

  useEffect(() => {
    accountRef.current = account;
  }, [account]);

  useEffect(() => {
    friendsRef.current = friends;
  }, [friends]);

  useEffect(() => {
    selectedFriendIdRef.current = selectedFriendId;
  }, [selectedFriendId]);

  useEffect(() => {
    mediaRef.current = media;
  }, [media]);

  // Load saved Private Account, Friends & Requests from localStorage
  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    if ("Notification" in window && Notification.permission === "granted") {
      setNotifEnabled(true);
    }

    try {
      const savedAcc = localStorage.getItem("saathplay_private_account");
      if (savedAcc) {
        const parsed: PrivateAccount = JSON.parse(savedAcc);
        setAccount(parsed);
        accountRef.current = parsed;
        setAuthName(parsed.name);
        setAuthView("login");
      } else {
        setAuthView("register");
      }

      const savedFriends = localStorage.getItem("saathplay_friends");
      if (savedFriends) {
        const parsedFriends: FriendItem[] = JSON.parse(savedFriends).map((f: FriendItem) => ({
          ...f,
          online: false,
          inWatchRoom: false,
        }));
        setFriends(parsedFriends);
        friendsRef.current = parsedFriends;
        if (parsedFriends.length > 0) setSelectedFriendId(parsedFriends[0].userId);
      }

      const savedReqs = localStorage.getItem("saathplay_friend_requests");
      if (savedReqs) {
        setFriendRequests(JSON.parse(savedReqs));
      }
    } catch {}

    const params = new URLSearchParams(window.location.search);
    const inviteRoom = params.get("room");
    if (inviteRoom) {
      setInputRoom(inviteRoom.toUpperCase());
    }
  }, []);

  const saveFriendsList = (updated: FriendItem[]) => {
    setFriends(updated);
    friendsRef.current = updated;
    localStorage.setItem(
      "saathplay_friends",
      JSON.stringify(updated.map(({ userId, name }) => ({ userId, name, online: false })))
    );
  };

  const saveRequestsList = (updated: FriendRequestItem[]) => {
    setFriendRequests(updated);
    localStorage.setItem("saathplay_friend_requests", JSON.stringify(updated));
  };

  // Presence heartbeat for Friends List
  useEffect(() => {
    if (!socket || !account) return;
    socket.emit("join-room", `USER_${account.userId}`);

    const sendHeartbeat = () => {
      friendsRef.current.forEach((f) => {
        socket.emit("send-message", {
          roomId: `USER_${f.userId}`,
          presencePingFrom: account.userId,
          presenceName: account.name,
          inWatchRoom: activePageRef.current === "watch",
          time: "",
        });
      });
    };

    sendHeartbeat();
    const timer = setInterval(sendHeartbeat, 5000);
    return () => clearInterval(timer);
  }, [socket, account]);

  // Attach call streams whenever call UI mounts
  useEffect(() => {
    if (callMode !== "none") {
      if (localCallVideoRef.current && localCallStreamRef.current && callMode === "video") {
        localCallVideoRef.current.srcObject = localCallStreamRef.current;
        localCallVideoRef.current.play().catch(() => {});
      }
      if (remoteCallStreamRef.current) {
        if (remoteCallVideoRef.current) {
          remoteCallVideoRef.current.srcObject = remoteCallStreamRef.current;
          remoteCallVideoRef.current.play().catch(() => {});
        }
        if (remoteCallAudioRef.current) {
          remoteCallAudioRef.current.srcObject = remoteCallStreamRef.current;
          remoteCallAudioRef.current.play().catch(() => {});
        }
      }
    }
  }, [callMode, partnerInCall]);

  useEffect(() => {
    if (partnerScreenActive && remoteScreenRef.current && remoteScreenStreamRef.current) {
      remoteScreenRef.current.srcObject = remoteScreenStreamRef.current;
      remoteScreenRef.current.play().catch(() => {});
    }
  }, [partnerScreenActive]);

  useEffect(() => {
    if (isSharingScreen && localScreenPreviewRef.current && localScreenStreamRef.current) {
      localScreenPreviewRef.current.srcObject = localScreenStreamRef.current;
      localScreenPreviewRef.current.play().catch(() => {});
    }
  }, [isSharingScreen]);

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

  const markPartnerPresent = () => {
    if (!partnerJoinedRef.current) {
      setPartnerJoined(true);
      partnerJoinedRef.current = true;
    }
  };

  useEffect(() => {
    if (typeof window !== "undefined" && !window.YT) {
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      document.body.appendChild(tag);
    }
  }, []);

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
      showToast("Notifications not supported.");
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === "granted") {
      setNotifEnabled(true);
      showToast("Alerts ON");
    } else {
      showToast("Allow notifications in Settings.");
    }
  };

  const clearRemoteScreenView = () => {
    if (remoteScreenStreamRef.current) {
      remoteScreenStreamRef.current.getTracks().forEach((t) => t.stop());
      remoteScreenStreamRef.current = null;
    }
    if (remoteScreenRef.current) {
      remoteScreenRef.current.srcObject = null;
    }
    screenPeerRef.current?.close();
    screenPeerRef.current = null;
    setPartnerScreenActive(false);
  };

  const cleanupCallState = (toastText?: string) => {
    localCallStreamRef.current?.getTracks().forEach((t) => t.stop());
    localCallStreamRef.current = null;
    remoteCallStreamRef.current?.getTracks().forEach((t) => t.stop());
    remoteCallStreamRef.current = null;
    if (localCallVideoRef.current) localCallVideoRef.current.srcObject = null;
    if (remoteCallVideoRef.current) remoteCallVideoRef.current.srcObject = null;
    if (remoteCallAudioRef.current) remoteCallAudioRef.current.srcObject = null;

    callPeerRef.current?.close();
    callPeerRef.current = null;
    activeCallRoomRef.current = "";
    setCallMode("none");
    setCallStateText("");
    setPartnerInCall(false);
    setIncomingCall(null);
    if (toastText) showToast(toastText);
  };

  useEffect(() => {
    const newSocket = io(SERVER_URL, { transports: ["websocket", "polling"] });
    setSocket(newSocket);

    newSocket.on("connect", () => {
      setConnected(true);
      if (accountRef.current) {
        newSocket.emit("join-room", `USER_${accountRef.current.userId}`);
      }
      if (roomIdRef.current && activePageRef.current === "watch") {
        roomJoinedAtRef.current = Date.now();
        newSocket.emit("join-room", roomIdRef.current);
      }
    });

    newSocket.on("disconnect", () => setConnected(false));

    newSocket.on("user-joined", (joinedSocketId?: string) => {
      if (activePageRef.current !== "watch" || !roomIdRef.current) return;
      if (joinedSocketId && joinedSocketId === newSocket.id) return;
      if (Date.now() - roomJoinedAtRef.current < 1200) return;

      markPartnerPresent();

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
      }

      if (localScreenStreamRef.current) {
        startScreenBroadcast(newSocket, roomIdRef.current, localScreenStreamRef.current);
      }
    });

    newSocket.on(
      "video-action",
      (data: { type: string; currentTime: number; url?: string; replyText?: string }) => {
        if (data.type === "call-declined") {
          cleanupCallState(data.replyText || "Call declined");
          return;
        }
        if (data.type === "call-ended") {
          cleanupCallState("Call ended");
          return;
        }

        if (activePageRef.current !== "watch") return;
        markPartnerPresent();

        if (data.type === "screen-stopped") {
          clearRemoteScreenView();
          return;
        }

        if (data.type.startsWith("music-")) {
          const audio = audioRef.current;
          isRemoteMusicAction.current = true;
          if (data.type === "music-load" && data.url) {
            setMusicUrl(data.url);
            setShowMusicBar(true);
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
          triggerSystemNotification("SaathPlay", "New video started", roomIdRef.current);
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
      }
    );

    newSocket.on(
      "webrtc-offer",
      async (
        payload:
          | {
              offer: RTCSessionDescriptionInit;
              channel?: string;
              callType?: "audio" | "video";
              targetRoom?: string;
              callerName?: string;
              fromPrivate?: boolean;
            }
          | RTCSessionDescriptionInit
      ) => {
        const offer = "offer" in payload ? payload.offer : payload;
        const channel = "channel" in payload && payload.channel ? payload.channel : "screen";

        if (channel === "call") {
          const cType: "audio" | "video" =
            "callType" in payload && payload.callType === "audio" ? "audio" : "video";
          const tRoom = ("targetRoom" in payload && payload.targetRoom) || roomIdRef.current || "";
          const cName = ("callerName" in payload && payload.callerName) || "Partner";
          const fromPrivate = Boolean("fromPrivate" in payload && payload.fromPrivate);

          if (typeof navigator !== "undefined" && navigator.vibrate) {
            navigator.vibrate([400, 200, 400, 200, 400]);
          }

          setIncomingCall({
            offer,
            callType: cType,
            targetRoom: tRoom,
            callerName: cName,
            fromPrivate,
          });

          triggerSystemNotification(
            cType === "video" ? `${cName} • Video Call` : `${cName} • Voice Call`,
            "Incoming call",
            fromPrivate ? "" : tRoom
          );
          return;
        }

        if (activePageRef.current !== "watch") return;
        markPartnerPresent();

        if (channel === "video") {
          localVideoStreamRef.current?.getTracks().forEach((t) => t.stop());
          localVideoStreamRef.current = null;
          setIsStreamingLocal(false);
        }

        const pc = setupPeer(newSocket, roomIdRef.current, channel);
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
          if (channel === "call") {
            setPartnerInCall(true);
            setCallStateText("Connected");
          }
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

    // Unified Message Receiver (Watch Room Chat + Private Room Chat/Media + Friend Requests + Presence)
    newSocket.on(
      "receive-message",
      (
        data: Omit<ChatMessage, "sender"> & {
          reactionTargetId?: string;
          emoji?: string;
          syncMediaUrl?: string;
          screenStopped?: boolean;
          friendRequestFrom?: { userId: string; name: string };
          friendAcceptedBy?: { userId: string; name: string };
          presencePingFrom?: string;
          presenceName?: string;
          inWatchRoom?: boolean;
          isPrivateChat?: boolean;
          senderName?: string;
        }
      ) => {
        if (data.presencePingFrom) {
          setFriends((prev) => {
            const exists = prev.some((f) => f.userId === data.presencePingFrom);
            if (!exists) return prev;
            const updated = prev.map((f) =>
              f.userId === data.presencePingFrom
                ? {
                    ...f,
                    name: data.presenceName || f.name,
                    online: true,
                    inWatchRoom: Boolean(data.inWatchRoom),
                  }
                : f
            );
            friendsRef.current = updated;
            return updated;
          });
          return;
        }

        if (data.friendRequestFrom) {
          const req = data.friendRequestFrom;
          setFriendRequests((prev) => {
            if (prev.some((r) => r.fromId === req.userId)) return prev;
            const next = [...prev, { fromId: req.userId, fromName: req.name }];
            localStorage.setItem("saathplay_friend_requests", JSON.stringify(next));
            return next;
          });
          showToast(`New friend request from ${req.name}`);
          return;
        }

        if (data.friendAcceptedBy) {
          const acc = data.friendAcceptedBy;
          setFriends((prev) => {
            if (prev.some((f) => f.userId === acc.userId)) return prev;
            const next = [...prev, { userId: acc.userId, name: acc.name, online: true }];
            friendsRef.current = next;
            localStorage.setItem(
              "saathplay_friends",
              JSON.stringify(next.map(({ userId, name }) => ({ userId, name, online: false })))
            );
            return next;
          });
          setSelectedFriendId(acc.userId);
          showToast(`${acc.name} added`);
          return;
        }

        // Private Room Direct Messages / Media / Reactions
        if (data.isPrivateChat) {
          if (data.reactionTargetId && data.emoji) {
            setPrivateMessages((prev) =>
              prev.map((msg) =>
                msg.id === data.reactionTargetId
                  ? {
                      ...msg,
                      reactions: Array.from(new Set([...(msg.reactions || []), data.emoji!])),
                    }
                  : msg
              )
            );
            return;
          }
          const msgId = data.id || `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          setPrivateMessages((prev) => [
            ...prev,
            { ...data, id: msgId, sender: data.senderName || "Partner", reactions: [] },
          ]);
          return;
        }

        if (data.screenStopped) {
          clearRemoteScreenView();
          return;
        }

        if (activePageRef.current !== "watch") return;
        markPartnerPresent();

        if (data.syncMediaUrl) {
          if (mediaRef.current.rawUrl !== data.syncMediaUrl) {
            resetMovieWebRTC();
            setMedia(parseMediaUrl(data.syncMediaUrl));
            triggerSystemNotification("SaathPlay", "New video started", roomIdRef.current);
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
          return;
        }

        const msgId = data.id || `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        setMessages((prev) => [...prev, { ...data, id: msgId, sender: "Partner", reactions: [] }]);
      }
    );

    return () => {
      newSocket.disconnect();
    };
  }, []);

  // Private Room Auth Handlers (Your Name + Password ONLY)
  const handleCreatePrivateAccount = (e: React.FormEvent) => {
    e.preventDefault();
    if (!authName.trim() || !authPassword.trim()) {
      showToast("Enter your name and password.");
      return;
    }
    const cleanPrefix = authName.trim().toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4) || "USER";
    const generatedId = `${cleanPrefix}${Math.floor(1000 + Math.random() * 9000)}`;

    const newAcc: PrivateAccount = {
      userId: generatedId,
      name: authName.trim(),
      password: authPassword.trim(),
    };

    localStorage.setItem("saathplay_private_account", JSON.stringify(newAcc));
    setAccount(newAcc);
    accountRef.current = newAcc;
    setIsLoggedInPrivate(true);
    setAuthPassword("");
    socket?.emit("join-room", `USER_${newAcc.userId}`);
  };

  const handlePrivateLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!account) {
      setAuthView("register");
      return;
    }
    if (authName.trim().toLowerCase() !== account.name.toLowerCase()) {
      showToast("Name does not match.");
      return;
    }
    if (authPassword.trim() !== account.password) {
      showToast("Incorrect password.");
      return;
    }
    setIsLoggedInPrivate(true);
    setAuthPassword("");
    socket?.emit("join-room", `USER_${account.userId}`);
  };

  const handleForgotPasswordReset = (e: React.FormEvent) => {
    e.preventDefault();
    if (!account) return;
    if (authName.trim().toLowerCase() !== account.name.toLowerCase()) {
      showToast("Enter your registered name.");
      return;
    }
    if (resetNewPass.trim().length < 3) {
      showToast("Enter a new password.");
      return;
    }
    const updatedAcc: PrivateAccount = {
      ...account,
      password: resetNewPass.trim(),
    };
    localStorage.setItem("saathplay_private_account", JSON.stringify(updatedAcc));
    setAccount(updatedAcc);
    accountRef.current = updatedAcc;
    setIsLoggedInPrivate(true);
    setResetNewPass("");
    showToast("Password updated");
  };

  // Friend Request Send / Accept / Decline
  const sendFriendRequest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!account || !socket) return;
    const targetId = addFriendIdInput.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!targetId || targetId === account.userId) {
      showToast("Enter a valid ID.");
      return;
    }
    if (friends.some((f) => f.userId === targetId)) {
      showToast("Already added.");
      return;
    }

    socket.emit("send-message", {
      roomId: `USER_${targetId}`,
      friendRequestFrom: { userId: account.userId, name: account.name },
      time: "",
    });
    setAddFriendIdInput("");
    showToast("Request sent");
  };

  const acceptFriendRequest = (req: FriendRequestItem) => {
    if (!account || !socket) return;
    const updatedFriends = [
      ...friends.filter((f) => f.userId !== req.fromId),
      { userId: req.fromId, name: req.fromName, online: true },
    ];
    saveFriendsList(updatedFriends);
    setSelectedFriendId(req.fromId);

    const remainingReqs = friendRequests.filter((r) => r.fromId !== req.fromId);
    saveRequestsList(remainingReqs);

    socket.emit("send-message", {
      roomId: `USER_${req.fromId}`,
      friendAcceptedBy: { userId: account.userId, name: account.name },
      time: "",
    });
  };

  const declineFriendRequest = (fromId: string) => {
    saveRequestsList(friendRequests.filter((r) => r.fromId !== fromId));
  };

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
        clearRemoteScreenView();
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
        triggerSystemNotification("SaathPlay", "Gallery movie started", roomIdRef.current);
      } else if (channel === "call") {
        const incomingStream = event.streams[0];
        remoteCallStreamRef.current = incomingStream;
        setPartnerInCall(true);
        setCallStateText("Connected");
        if (remoteCallVideoRef.current) {
          remoteCallVideoRef.current.srcObject = incomingStream;
          remoteCallVideoRef.current.play().catch(() => {});
        }
        if (remoteCallAudioRef.current) {
          remoteCallAudioRef.current.srcObject = incomingStream;
          remoteCallAudioRef.current.play().catch(() => {});
        }
      } else {
        const incomingStream = event.streams[0];
        remoteScreenStreamRef.current = incomingStream;
        setPartnerScreenActive(true);
        if (remoteScreenRef.current) {
          remoteScreenRef.current.srcObject = incomingStream;
          remoteScreenRef.current.play().catch(() => {});
        }
        incomingStream.getTracks().forEach((track) => {
          track.onended = () => clearRemoteScreenView();
        });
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

  const startCall = async (mode: "audio" | "video", fromPrivatePanel = false) => {
    if (!socket) return;

    let targetRoom = "";
    const callerLabel = account?.name || "Partner";

    if (fromPrivatePanel) {
      const targetFriend = friends.find((f) => f.userId === selectedFriendId) || friends[0];
      if (!targetFriend) {
        showToast("Add a friend first.");
        return;
      }
      if (!targetFriend.online) {
        showToast(`${targetFriend.name} is inactive.`);
        return;
      }
      targetRoom = `USER_${targetFriend.userId}`;
    } else {
      if (!partnerJoinedRef.current) {
        showToast("Partner is inactive.");
        return;
      }
      targetRoom = roomIdRef.current;
    }

    if (!targetRoom) return;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: mode === "video",
      });

      if (mode === "audio") {
        stream.getVideoTracks().forEach((t) => t.stop());
      }

      localCallStreamRef.current = stream;
      activeCallRoomRef.current = targetRoom;
      setCallMode(mode);
      setCallStateText("Ringing...");
      setPartnerInCall(false);
      setMicMuted(false);
      setCamOff(mode === "audio");

      if (mode === "video" && localCallVideoRef.current) {
        localCallVideoRef.current.srcObject = stream;
      }

      const pc = setupPeer(socket, targetRoom, "call");
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit("webrtc-offer", {
        roomId: targetRoom,
        offer,
        channel: "call",
        callType: mode,
        targetRoom: fromPrivatePanel && account ? `USER_${account.userId}` : targetRoom,
        callerName: callerLabel,
        fromPrivate: fromPrivatePanel,
      });
    } catch {
      showToast("Allow microphone/camera access.");
    }
  };

  const acceptIncomingCall = async () => {
    if (!incomingCall || !socket) return;
    const { offer, callType, targetRoom } = incomingCall;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: callType === "video",
      });

      if (callType === "audio") {
        stream.getVideoTracks().forEach((t) => t.stop());
      }

      localCallStreamRef.current = stream;
      activeCallRoomRef.current = targetRoom;
      setCallMode(callType);
      setCallStateText("Connected");
      setPartnerInCall(true);
      setMicMuted(false);
      setCamOff(callType === "audio");
      setIncomingCall(null);

      if (callType === "video" && localCallVideoRef.current) {
        localCallVideoRef.current.srcObject = stream;
      }

      const pc = setupPeer(socket, targetRoom, "call");
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      socket.emit("webrtc-answer", {
        roomId: targetRoom,
        answer,
        channel: "call",
      });
    } catch {
      showToast("Allow microphone/camera access.");
    }
  };

  const declineIncomingCall = (customReply?: string) => {
    if (!incomingCall || !socket) {
      setIncomingCall(null);
      return;
    }
    socket.emit("video-action", {
      roomId: incomingCall.targetRoom,
      type: "call-declined",
      currentTime: 0,
      replyText: customReply || "Call declined",
    });
    setIncomingCall(null);
    if (customReply) {
      showToast(customReply);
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
    if (!stream || callMode !== "video") return;
    stream.getVideoTracks().forEach((t) => (t.enabled = !t.enabled));
    setCamOff((prev) => !prev);
  };

  const endCall = () => {
    const targetRoom = activeCallRoomRef.current || roomIdRef.current;
    if (socket && targetRoom) {
      socket.emit("video-action", {
        roomId: targetRoom,
        type: "call-ended",
        currentTime: 0,
      });
    }
    cleanupCallState("Call ended");
  };

  const showToast = (msg: string) => {
    setNudgeAlert(msg);
    setTimeout(() => setNudgeAlert(null), 3500);
  };

  const createRoom = () => {
    const code = Math.random().toString(36).substring(2, 8).toUpperCase();
    setRoomId(code);
    roomIdRef.current = code;
    setInputRoom(code);
    setPartnerJoined(false);
    partnerJoinedRef.current = false;
    roomJoinedAtRef.current = Date.now();
    activePageRef.current = "watch";
    setActivePage("watch");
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
    activePageRef.current = "watch";
    setActivePage("watch");
    socket?.emit("join-room", code);
  };

  const leaveWatchRoom = () => {
    resetMovieWebRTC();
    clearRemoteScreenView();
    setRoomId("");
    roomIdRef.current = "";
    setPartnerJoined(false);
    partnerJoinedRef.current = false;
    activePageRef.current = "home";
    setActivePage("home");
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
          }
        }
      } catch {
        showToast("Tap Play on video.");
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

  const startScreenShare = async () => {
    try {
      if (!socket) return;
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      localScreenStreamRef.current = stream;
      setIsSharingScreen(true);

      await startScreenBroadcast(socket, roomIdRef.current, stream);

      stream.getTracks().forEach((track) => {
        track.onended = () => stopScreenShare();
      });
    } catch {
      showToast("Screen share cancelled.");
    }
  };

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
  };

  // Instant Camera (Supports both Watch Room and Private Room)
  const openInstantCamera = async (
    target: "watch" | "private",
    mode: "user" | "environment" = facingMode
  ) => {
    try {
      setCameraTarget(target);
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
      showToast("Allow camera access.");
    }
  };

  const flipInstantCamera = () => {
    const next = facingMode === "user" ? "environment" : "user";
    setFacingMode(next);
    openInstantCamera(cameraTarget, next);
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

    if (cameraTarget === "private") {
      const targetFriend = friends.find((f) => f.userId === selectedFriendId) || friends[0];
      if (!targetFriend) {
        showToast("Add a friend first.");
        closeInstantCamera();
        return;
      }
      socket?.emit("send-message", {
        id: msgId,
        roomId: `USER_${targetFriend.userId}`,
        image: base64,
        isSnap: true,
        filterName: activeFilter.name,
        isPrivateChat: true,
        senderName: account?.name || "Partner",
        time,
      });
      setPrivateMessages((prev) => [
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
    } else {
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
    }

    closeInstantCamera();
  };

  // Voice Note Recording (Watch Room & Private Room)
  const toggleVoiceRecording = async (target: "watch" | "private") => {
    const currentlyRecording = target === "watch" ? isRecordingWatchVoice : isRecordingPrivateVoice;
    if (currentlyRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      if (target === "watch") setIsRecordingWatchVoice(false);
      else setIsRecordingPrivateVoice(false);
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

          if (target === "private") {
            const targetFriend = friendsRef.current.find((f) => f.userId === selectedFriendIdRef.current) || friendsRef.current[0];
            if (!targetFriend) return;
            socket?.emit("send-message", {
              id: msgId,
              roomId: `USER_${targetFriend.userId}`,
              audio: base64,
              isPrivateChat: true,
              senderName: accountRef.current?.name || "Partner",
              time,
            });
            setPrivateMessages((prev) => [...prev, { id: msgId, sender: "You", audio: base64, reactions: [], time }]);
          } else {
            socket?.emit("send-message", { id: msgId, roomId: roomIdRef.current, audio: base64, time });
            setMessages((prev) => [...prev, { id: msgId, sender: "You", audio: base64, reactions: [], time }]);
          }
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      if (target === "watch") setIsRecordingWatchVoice(true);
      else setIsRecordingPrivateVoice(true);
    } catch {
      showToast("Allow microphone access.");
    }
  };

  // Watch Room Chat & Media Handlers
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
      showToast("Keep video under 15MB.");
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

  // Private Room Direct Chat, Photo, Video & Reactions Handlers
  const getTargetFriend = () => friends.find((f) => f.userId === selectedFriendId) || friends[0];

  const sendPrivateChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!privateChatText.trim()) return;
    const targetFriend = getTargetFriend();
    if (!targetFriend) {
      showToast("Add a friend first.");
      return;
    }
    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const msgId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    socket?.emit("send-message", {
      id: msgId,
      roomId: `USER_${targetFriend.userId}`,
      text: privateChatText,
      isPrivateChat: true,
      senderName: account?.name || "Partner",
      time,
    });
    setPrivateMessages((prev) => [...prev, { id: msgId, sender: "You", text: privateChatText, reactions: [], time }]);
    setPrivateChatText("");
  };

  const handlePrivatePhotoShare = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetFriend = getTargetFriend();
    if (!file || !targetFriend) return;
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = reader.result as string;
      const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const msgId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      socket?.emit("send-message", {
        id: msgId,
        roomId: `USER_${targetFriend.userId}`,
        image: base64,
        isPrivateChat: true,
        senderName: account?.name || "Partner",
        time,
      });
      setPrivateMessages((prev) => [...prev, { id: msgId, sender: "You", image: base64, reactions: [], time }]);
    };
    reader.readAsDataURL(file);
  };

  const handlePrivateVideoShare = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetFriend = getTargetFriend();
    if (!file || !targetFriend) return;
    if (file.size > 15 * 1024 * 1024) {
      showToast("Keep video under 15MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = reader.result as string;
      const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const msgId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      socket?.emit("send-message", {
        id: msgId,
        roomId: `USER_${targetFriend.userId}`,
        video: base64,
        isPrivateChat: true,
        senderName: account?.name || "Partner",
        time,
      });
      setPrivateMessages((prev) => [...prev, { id: msgId, sender: "You", video: base64, reactions: [], time }]);
    };
    reader.readAsDataURL(file);
  };

  const handleReactToPrivateMessage = (targetId: string, emoji: string) => {
    const targetFriend = getTargetFriend();
    setPrivateMessages((prev) =>
      prev.map((msg) =>
        msg.id === targetId
          ? { ...msg, reactions: Array.from(new Set([...(msg.reactions || []), emoji])) }
          : msg
      )
    );
    if (targetFriend) {
      socket?.emit("send-message", {
        roomId: `USER_${targetFriend.userId}`,
        reactionTargetId: targetId,
        emoji,
        isPrivateChat: true,
        time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      });
    }
    setActivePrivateReactionId(null);
  };

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100 font-sans">
      <audio ref={remoteCallAudioRef} autoPlay playsInline className="hidden" />

      {nudgeAlert && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 bg-rose-600 text-white px-5 py-2.5 rounded-full shadow-lg flex items-center gap-2">
          <Heart className="w-4 h-4 fill-white" />
          <span className="text-xs font-medium">{nudgeAlert}</span>
        </div>
      )}

      {/* Incoming Call Modal */}
      {incomingCall && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-neutral-900 border border-rose-500/40 rounded-3xl p-6 text-center space-y-6 shadow-2xl">
            <div className="mx-auto w-16 h-16 rounded-full bg-rose-600/20 border border-rose-500/50 flex items-center justify-center animate-pulse">
              {incomingCall.callType === "video" ? (
                <Video className="w-8 h-8 text-rose-400" />
              ) : (
                <PhoneIncoming className="w-8 h-8 text-emerald-400" />
              )}
            </div>

            <div className="space-y-1">
              <h3 className="text-lg font-bold">
                {incomingCall.callType === "video" ? "Incoming Video Call" : "Incoming Voice Call"}
              </h3>
              <p className="text-xs text-neutral-400">{incomingCall.callerName || "Partner"}</p>
            </div>

            <div className="flex items-center justify-center gap-6 pt-2">
              <button
                type="button"
                onClick={() => declineIncomingCall("Call declined")}
                className="flex flex-col items-center gap-1.5"
              >
                <span className="w-14 h-14 rounded-full bg-red-600 hover:bg-red-500 flex items-center justify-center text-white shadow-lg">
                  <PhoneOff className="w-6 h-6" />
                </span>
                <span className="text-xs text-neutral-300">Decline</span>
              </button>

              <button
                type="button"
                onClick={acceptIncomingCall}
                className="flex flex-col items-center gap-1.5"
              >
                <span className="w-14 h-14 rounded-full bg-emerald-600 hover:bg-emerald-500 flex items-center justify-center text-white shadow-lg animate-bounce">
                  <Phone className="w-6 h-6" />
                </span>
                <span className="text-xs text-emerald-300 font-medium">Accept</span>
              </button>
            </div>

            <div className="pt-3 border-t border-neutral-800 flex justify-center">
              <button
                type="button"
                onClick={() => declineIncomingCall("Call you back later")}
                className="px-4 py-2 rounded-full bg-neutral-800 hover:bg-neutral-700 text-xs text-neutral-200 flex items-center gap-1.5"
              >
                <MessageSquare className="w-3.5 h-3.5 text-rose-400" />
                Call you back later
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Private Room Call Overlay */}
      {activePage !== "watch" && callMode !== "none" && (
        <div className="fixed inset-0 z-40 bg-neutral-950/95 backdrop-blur flex flex-col items-center justify-center p-4">
          <div className="w-full max-w-md bg-neutral-900 border border-neutral-800 rounded-3xl p-5 space-y-5 text-center">
            <div className="flex items-center justify-between">
              <span className="text-xs text-emerald-400 font-medium flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 animate-pulse" />
                {callMode === "video" ? "Video Call" : "Voice Call"}
              </span>
              <span className="text-xs text-neutral-400">{callStateText}</span>
            </div>

            {callMode === "video" ? (
              <div className="relative w-full aspect-[3/4] rounded-2xl overflow-hidden bg-black border border-neutral-800">
                <video
                  ref={remoteCallVideoRef}
                  autoPlay
                  playsInline
                  className="w-full h-full object-cover"
                />
                {!partnerInCall && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-neutral-400 text-xs gap-2">
                    <Video className="w-8 h-8 text-rose-500 animate-pulse" />
                    <span>Ringing...</span>
                  </div>
                )}
                <div className="absolute bottom-3 right-3 w-24 h-32 rounded-xl overflow-hidden bg-neutral-900 border border-neutral-700 shadow-lg">
                  <video
                    ref={localCallVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
            ) : (
              <div className="py-12 flex flex-col items-center justify-center space-y-3">
                <div className="w-20 h-20 rounded-full bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center">
                  <Phone className="w-9 h-9 text-emerald-400 animate-pulse" />
                </div>
                <h3 className="text-base font-semibold">Voice Call</h3>
                <p className="text-xs text-neutral-400">{callStateText}</p>
              </div>
            )}

            <div className="flex items-center justify-center gap-4 pt-2">
              <button
                type="button"
                onClick={toggleMic}
                className={`p-3.5 rounded-full ${
                  micMuted ? "bg-amber-600 text-white" : "bg-neutral-800 text-neutral-200"
                }`}
              >
                {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>

              {callMode === "video" && (
                <button
                  type="button"
                  onClick={toggleCam}
                  className={`p-3.5 rounded-full ${
                    camOff ? "bg-amber-600 text-white" : "bg-neutral-800 text-neutral-200"
                  }`}
                >
                  {camOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
                </button>
              )}

              <button
                type="button"
                onClick={endCall}
                className="px-6 py-3.5 rounded-full bg-red-600 hover:bg-red-500 text-white text-sm font-medium flex items-center gap-2"
              >
                <PhoneOff className="w-4 h-4" />
                End Call
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Instant Camera Modal */}
      {cameraOpen && (
        <div className="fixed inset-0 z-50 bg-black/95 flex flex-col items-center justify-center p-4">
          <div className="w-full max-w-md bg-neutral-900 rounded-2xl overflow-hidden border border-neutral-800">
            <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-800">
              <span className="text-sm font-semibold flex items-center gap-2">
                <Camera className="w-4 h-4 text-rose-500" />
                {activeFilter.name}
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
                    ❤️ SaathPlay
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
              >
                <SwitchCamera className="w-5 h-5" />
              </button>
              <button
                onClick={captureAndSendSnap}
                className="px-6 py-3 rounded-full bg-rose-600 hover:bg-rose-500 font-medium text-sm flex items-center gap-2"
              >
                <Camera className="w-4 h-4" />
                Send
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="border-b border-neutral-800 px-5 py-4 flex items-center justify-between bg-neutral-900/70 backdrop-blur">
        <div className="flex items-center gap-2.5">
          {activePage !== "home" && (
            <button
              type="button"
              onClick={() => {
                if (activePage === "watch") leaveWatchRoom();
                else setActivePage("home");
              }}
              className="p-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 mr-1"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="w-9 h-9 rounded-xl bg-rose-600 flex items-center justify-center">
            <Sparkles className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight">SaathPlay</h1>
            <p className="text-xs text-neutral-400">
              {activePage === "private" ? "Private Room" : "Watch Together"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={enablePhoneNotifications}
            className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full transition ${
              notifEnabled
                ? "bg-emerald-600/20 text-emerald-300 border border-emerald-500/30"
                : "bg-rose-600/20 text-rose-300 border border-rose-500/40"
            }`}
          >
            {notifEnabled ? <BellRing className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
            <span>{notifEnabled ? "Alerts ON" : "Alerts"}</span>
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

      {/* PAGE 1: HOME SCREEN */}
      {activePage === "home" && (
        <main className="max-w-md mx-auto px-5 py-12 space-y-6">
          <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-6 space-y-5">
            <button
              onClick={createRoom}
              className="w-full py-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 font-medium transition flex items-center justify-center gap-2"
            >
              <Users className="w-5 h-5" />
              Make a New Room
            </button>

            <div className="relative flex items-center justify-center">
              <div className="border-t border-neutral-800 w-full" />
              <span className="bg-neutral-900 px-3 text-xs text-neutral-500 uppercase">OR</span>
              <div className="border-t border-neutral-800 w-full" />
            </div>

            <div className="space-y-3">
              <input
                type="text"
                placeholder="Room code enter here"
                value={inputRoom}
                onChange={(e) => setInputRoom(e.target.value.toUpperCase())}
                className="w-full px-4 py-3 rounded-xl bg-neutral-950 border border-neutral-800 text-center tracking-widest uppercase focus:outline-none focus:border-rose-500"
              />
              <button
                onClick={joinRoom}
                className="w-full py-3 rounded-xl bg-neutral-800 hover:bg-neutral-700 font-medium transition"
              >
                Join Here
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActivePage("private")}
            className="w-full py-3.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 border border-rose-500/30 text-sm font-medium text-rose-300 transition flex items-center justify-center gap-2"
          >
            <Lock className="w-4 h-4 text-rose-500" />
            <span>Private Room</span>
            {friendRequests.length > 0 && (
              <span className="ml-1 px-2 py-0.5 text-[10px] rounded-full bg-rose-600 text-white font-bold">
                {friendRequests.length}
              </span>
            )}
          </button>
        </main>
      )}

      {/* PAGE 2: SEPARATE FULL-SCREEN PRIVATE ROOM PAGE (Login + Friends + Calls + Full Media Chat) */}
      {activePage === "private" && (
        <main className="max-w-lg mx-auto px-4 py-6">
          {!isLoggedInPrivate ? (
            /* Clean Professional Login / Create Account / Forgot Password Page */
            <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-6 space-y-5 mt-6">
              <div className="flex items-center justify-between border-b border-neutral-800 pb-3">
                <h2 className="text-base font-semibold flex items-center gap-2 text-rose-300">
                  <Lock className="w-4 h-4 text-rose-500" />
                  {authView === "login"
                    ? "Private Room Login"
                    : authView === "register"
                    ? "Create Account"
                    : "Reset Password"}
                </h2>
                {account && (
                  <div className="flex gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => setAuthView("login")}
                      className={authView === "login" ? "text-rose-400 font-semibold" : "text-neutral-400"}
                    >
                      Login
                    </button>
                    <button
                      type="button"
                      onClick={() => setAuthView("forgot")}
                      className={authView === "forgot" ? "text-rose-400 font-semibold" : "text-neutral-400"}
                    >
                      Forgot Password?
                    </button>
                  </div>
                )}
              </div>

              {authView === "register" && (
                <form onSubmit={handleCreatePrivateAccount} className="space-y-3.5">
                  <input
                    type="text"
                    placeholder="Your Name"
                    value={authName}
                    onChange={(e) => setAuthName(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl bg-neutral-950 border border-neutral-800 text-sm focus:outline-none focus:border-rose-500"
                  />
                  <input
                    type="password"
                    placeholder="Password"
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl bg-neutral-950 border border-neutral-800 text-sm focus:outline-none focus:border-rose-500"
                  />
                  <button
                    type="submit"
                    className="w-full py-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-sm font-semibold"
                  >
                    Continue
                  </button>
                </form>
              )}

              {authView === "login" && account && (
                <form onSubmit={handlePrivateLogin} className="space-y-3.5">
                  <input
                    type="text"
                    placeholder="Your Name"
                    value={authName}
                    onChange={(e) => setAuthName(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl bg-neutral-950 border border-neutral-800 text-sm focus:outline-none focus:border-rose-500"
                  />
                  <input
                    type="password"
                    placeholder="Password"
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl bg-neutral-950 border border-neutral-800 text-sm focus:outline-none focus:border-rose-500"
                  />
                  <button
                    type="submit"
                    className="w-full py-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-sm font-semibold"
                  >
                    Login
                  </button>
                  <div className="flex items-center justify-between pt-1 text-xs">
                    <button
                      type="button"
                      onClick={() => setAuthView("forgot")}
                      className="text-rose-400 hover:underline flex items-center gap-1"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Forgot Password?
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthName("");
                        setAuthPassword("");
                        setAuthView("register");
                      }}
                      className="text-neutral-400 hover:underline"
                    >
                      Create Account
                    </button>
                  </div>
                </form>
              )}

              {authView === "forgot" && account && (
                <form onSubmit={handleForgotPasswordReset} className="space-y-3.5">
                  <input
                    type="text"
                    placeholder="Your Name"
                    value={authName}
                    onChange={(e) => setAuthName(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl bg-neutral-950 border border-neutral-800 text-sm focus:outline-none focus:border-rose-500"
                  />
                  <input
                    type="password"
                    placeholder="New Password"
                    value={resetNewPass}
                    onChange={(e) => setResetNewPass(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl bg-neutral-950 border border-neutral-800 text-sm focus:outline-none focus:border-rose-500"
                  />
                  <button
                    type="submit"
                    className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold"
                  >
                    Reset Password
                  </button>
                </form>
              )}
            </div>
          ) : (
            /* Authenticated Private Room Dashboard */
            <div className="space-y-4">
              {/* Account Header Bar */}
              <div className="bg-neutral-900 border border-neutral-800 rounded-2xl px-4 py-3 flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-neutral-100">{account?.name}</p>
                  <p className="text-xs text-neutral-400">
                    ID: <span className="font-mono text-rose-400 font-bold">{account?.userId}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsLoggedInPrivate(false)}
                  className="px-3 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs text-neutral-300 flex items-center gap-1"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Lock
                </button>
              </div>

              {/* Friend Requests & Friend List */}
              <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-4 space-y-3">
                {friendRequests.length > 0 && (
                  <div className="p-3 rounded-xl bg-rose-600/10 border border-rose-500/30 space-y-2">
                    <p className="text-xs font-semibold text-rose-300">
                      Requests ({friendRequests.length})
                    </p>
                    {friendRequests.map((req) => (
                      <div
                        key={req.fromId}
                        className="flex items-center justify-between bg-neutral-950 px-3 py-2 rounded-lg text-xs"
                      >
                        <span>
                          {req.fromName} <span className="text-neutral-500">({req.fromId})</span>
                        </span>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => acceptFriendRequest(req)}
                            className="px-2.5 py-1 rounded bg-emerald-600 text-white text-[11px]"
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            onClick={() => declineFriendRequest(req.fromId)}
                            className="px-2 py-1 rounded bg-neutral-800 text-neutral-300 text-[11px]"
                          >
                            X
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <form onSubmit={sendFriendRequest} className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Enter Friend ID"
                    value={addFriendIdInput}
                    onChange={(e) => setAddFriendIdInput(e.target.value.toUpperCase())}
                    className="flex-1 px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-xs font-mono uppercase focus:outline-none focus:border-rose-500"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs font-medium flex items-center gap-1"
                  >
                    <UserPlus className="w-3.5 h-3.5 text-rose-400" />
                    Add
                  </button>
                </form>

                <div className="space-y-1.5">
                  <p className="text-xs text-neutral-400 flex items-center gap-1">
                    <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                    Friends ({friends.length})
                  </p>
                  {friends.map((f) => (
                    <button
                      key={f.userId}
                      type="button"
                      onClick={() => setSelectedFriendId(f.userId)}
                      className={`w-full px-3 py-2.5 rounded-xl border text-left flex items-center justify-between text-xs transition ${
                        selectedFriendId === f.userId
                          ? "bg-neutral-800 border-rose-500/50"
                          : "bg-neutral-950 border-neutral-800"
                      }`}
                    >
                      <div>
                        <p className="font-medium text-neutral-100">{f.name}</p>
                        <p className="text-[10px] text-neutral-400 font-mono">{f.userId}</p>
                      </div>
                      <span
                        className={`flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full ${
                          f.online
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-neutral-800 text-neutral-500"
                        }`}
                      >
                        <Circle
                          className={`w-2 h-2 fill-current ${
                            f.online ? "text-emerald-400" : "text-neutral-500"
                          }`}
                        />
                        {f.online ? "Active" : "Inactive"}
                      </span>
                    </button>
                  ))}
                </div>

                {/* Direct Voice Call & Video Call */}
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => startCall("audio", true)}
                    className="py-2.5 px-3 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-medium flex items-center justify-center gap-1.5"
                  >
                    <Phone className="w-4 h-4" />
                    Voice Call
                  </button>
                  <button
                    type="button"
                    onClick={() => startCall("video", true)}
                    className="py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium flex items-center justify-center gap-1.5"
                  >
                    <Video className="w-4 h-4" />
                    Video Call
                  </button>
                </div>
              </div>

              {/* Private Chat with Camera, Photo, Video, Voice Note & Reactions */}
              <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-4 flex flex-col h-[380px]">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold">Chat</h3>
                  <button
                    onClick={() => openInstantCamera("private")}
                    className="px-2.5 py-1.5 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-rose-300 text-xs font-medium flex items-center gap-1"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Camera
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto space-y-3 pr-1">
                  {privateMessages.map((m) => (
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
                            {m.filterName || "Snap"}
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
                              setActivePrivateReactionId((prev) => (prev === m.id ? null : m.id))
                            }
                            className="text-[11px] opacity-80 hover:opacity-100 bg-black/20 px-2 py-0.5 rounded-full"
                          >
                            + React
                          </button>
                          <span className="text-[10px] opacity-75">{m.time}</span>
                        </div>
                      </div>

                      {activePrivateReactionId === m.id && (
                        <div className="flex items-center gap-1.5 bg-neutral-950 border border-neutral-700 px-2.5 py-1.5 rounded-full shadow-lg mt-1 z-10">
                          {QUICK_REACTIONS.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => handleReactToPrivateMessage(m.id, emoji)}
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

                <form
                  onSubmit={sendPrivateChat}
                  className="flex items-center gap-1.5 pt-3 border-t border-neutral-800 mt-2"
                >
                  <button
                    type="button"
                    onClick={() => openInstantCamera("private")}
                    className="p-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-rose-400"
                  >
                    <Camera className="w-4 h-4" />
                  </button>

                  <label className="cursor-pointer p-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300">
                    <ImageIcon className="w-4 h-4" />
                    <input type="file" accept="image/*" onChange={handlePrivatePhotoShare} className="hidden" />
                  </label>

                  <label className="cursor-pointer p-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300">
                    <Film className="w-4 h-4" />
                    <input type="file" accept="video/*" onChange={handlePrivateVideoShare} className="hidden" />
                  </label>

                  <button
                    type="button"
                    onClick={() => toggleVoiceRecording("private")}
                    className={`p-2 rounded-xl transition ${
                      isRecordingPrivateVoice
                        ? "bg-red-600 text-white animate-pulse"
                        : "bg-neutral-800 hover:bg-neutral-700 text-emerald-400"
                    }`}
                  >
                    <Mic className="w-4 h-4" />
                  </button>

                  <input
                    type="text"
                    placeholder="Message..."
                    value={privateChatText}
                    onChange={(e) => setPrivateChatText(e.target.value)}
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
          )}
        </main>
      )}

      {/* PAGE 3: WATCH ROOM */}
      {activePage === "watch" && (
        <main className="max-w-5xl mx-auto p-4 md:p-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-4">
            {/* Room Bar + Active/Inactive Status + Call Controls */}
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
                <span
                  className={`flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full ${
                    partnerJoined
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-neutral-800 text-neutral-400"
                  }`}
                >
                  <Circle
                    className={`w-2 h-2 fill-current ${
                      partnerJoined ? "text-emerald-400" : "text-neutral-500"
                    }`}
                  />
                  {partnerJoined ? "Active" : "Inactive"}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {callMode === "none" ? (
                  <>
                    <button
                      onClick={() => startCall("audio", false)}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-medium flex items-center gap-1.5"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      Voice Call
                    </button>
                    <button
                      onClick={() => startCall("video", false)}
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

            {/* Active Live Voice/Video Call Strip inside Watch Room */}
            {callMode !== "none" && (
              <div className="bg-neutral-900 border border-rose-500/30 rounded-2xl p-3 flex items-center justify-between gap-3">
                {callMode === "video" ? (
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
                          Ringing...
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
                ) : (
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-full bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center">
                      <Phone className="w-4 h-4 text-emerald-400 animate-pulse" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-emerald-300">Voice Call ({callStateText})</p>
                    </div>
                  </div>
                )}

                <span className="text-xs text-emerald-400 font-medium flex items-center gap-1">
                  <Radio className="w-3.5 h-3.5 animate-pulse" />
                  {callMode === "video" ? "Live VC" : "Voice"}
                </span>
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
                  placeholder="Paste video link..."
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
                  Gallery Movie
                  <input type="file" accept="video/*" onChange={handleLocalVideoFile} className="hidden" />
                </label>

                <button
                  onClick={() => setShowMusicBar((p) => !p)}
                  className="px-3.5 py-2 rounded-xl bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/40 text-purple-300 text-xs font-medium flex items-center gap-1.5"
                >
                  <Music className="w-3.5 h-3.5" />
                  Music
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
                    Stop Share
                  </button>
                )}
              </div>

              {showMusicBar && (
                <div className="pt-3 border-t border-neutral-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-purple-300 flex items-center gap-1.5">
                      <Music className="w-3.5 h-3.5" />
                      Music
                    </span>
                    <label className="cursor-pointer text-xs px-2.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300">
                      Audio File
                      <input type="file" accept="audio/*" onChange={handleLocalMusicFile} className="hidden" />
                    </label>
                  </div>
                  <form onSubmit={handleLoadMusic} className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Audio link..."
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

            {/* Live Screen Share Box */}
            {(partnerScreenActive || isSharingScreen) && (
              <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] bg-sky-500/20 text-sky-300 px-2 py-0.5 rounded-full flex items-center gap-1">
                    <Radio className="w-3 h-3 animate-pulse" />
                    {partnerScreenActive ? "Partner Screen" : "Your Screen"}
                  </span>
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
                ) : (
                  <video
                    ref={localScreenPreviewRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full max-h-56 rounded-xl bg-black object-contain border border-sky-500/30"
                  />
                )}
              </div>
            )}
          </div>

          {/* Right Column: Friends List + Room Chat */}
          <div className="space-y-4">
            {/* Friends List inside Room */}
            <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-neutral-300 flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Friends ({friends.length})
                </h3>
                {account && (
                  <span className="text-[10px] font-mono text-neutral-500">{account.userId}</span>
                )}
              </div>

              <form onSubmit={sendFriendRequest} className="flex gap-1.5">
                <input
                  type="text"
                  placeholder="Friend ID"
                  value={addFriendIdInput}
                  onChange={(e) => setAddFriendIdInput(e.target.value.toUpperCase())}
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-neutral-950 border border-neutral-800 text-xs font-mono uppercase focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-xs"
                >
                  Add
                </button>
              </form>

              {friends.length > 0 && (
                <div className="space-y-1.5 max-h-28 overflow-y-auto">
                  {friends.map((f) => (
                    <div
                      key={f.userId}
                      className="px-3 py-1.5 rounded-xl bg-neutral-950 border border-neutral-800 flex items-center justify-between text-xs"
                    >
                      <span className="font-medium text-neutral-200">{f.name}</span>
                      <span
                        className={`flex items-center gap-1 text-[10px] ${
                          f.online ? "text-emerald-400" : "text-neutral-500"
                        }`}
                      >
                        <Circle className="w-2 h-2 fill-current" />
                        {f.online ? "Active" : "Inactive"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Room Chat */}
            <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-4 flex flex-col h-[430px]">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold">Chat</h3>
                <button
                  onClick={() => openInstantCamera("watch")}
                  className="px-2.5 py-1.5 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-rose-300 text-xs font-medium flex items-center gap-1"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Camera
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-3 pr-1">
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
                          {m.filterName || "Snap"}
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
                  onClick={() => openInstantCamera("watch")}
                  className="p-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-rose-400"
                >
                  <Camera className="w-4 h-4" />
                </button>

                <label className="cursor-pointer p-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300">
                  <ImageIcon className="w-4 h-4" />
                  <input type="file" accept="image/*" onChange={handlePhotoShare} className="hidden" />
                </label>

                <label className="cursor-pointer p-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300">
                  <Film className="w-4 h-4" />
                  <input type="file" accept="video/*" onChange={handleChatVideoShare} className="hidden" />
                </label>

                <button
                  type="button"
                  onClick={() => toggleVoiceRecording("watch")}
                  className={`p-2 rounded-xl transition ${
                    isRecordingWatchVoice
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