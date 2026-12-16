// ==========================================
// GOMINGLE - COMPLETE APP.JS
// ==========================================

// ===== BRAND & SERVER SETTINGS =====

const APP_NAME = "Gomingle";

const SERVER_URL = "https://gaaji-server.onrender.com";


// ==========================================
// SOCKET.IO CONNECTION
// ==========================================

const socket = io(SERVER_URL, {

    transports: ["polling", "websocket"],

    reconnection: true,

    reconnectionAttempts: Infinity,

    reconnectionDelay: 2000,

    reconnectionDelayMax: 10000,

    timeout: 25000

});


// ==========================================
// HTML ELEMENTS
// ==========================================

const localVideo = document.getElementById("local");

const remoteVideo = document.getElementById("remote");

const messages = document.getElementById("messages");

const onlineUsersElement =
    document.getElementById("onlineUsers");

const micBtn = document.getElementById("micBtn");

const camBtn = document.getElementById("camBtn");


// ==========================================
// WEBRTC VARIABLES
// ==========================================

let pc = null;

let localStream = null;

let micOn = true;

let camOn = true;

let isInitiator = false;

let makingOffer = false;

let ignoreOffer = false;

let iceCandidateQueue = [];


// ==========================================
// ICE SERVER CONFIGURATION
// ==========================================

const iceConfig = {

    iceServers: [

        {
            urls: "stun:stun.l.google.com:19302"
        },

        {
            urls: "stun:stun1.l.google.com:19302"
        },

        {
            urls: "stun:stun2.l.google.com:19302"
        },

        {
            urls: "turn:openrelayproject.org:443?transport=tcp",
            username: "openrelayproject",
            credential: "openrelayproject"
        }

        // Add your own authorized TURN server
        // credentials here for production use.

    ],

    iceCandidatePoolSize: 10

};


// ==========================================
// REAL-TIME ONLINE USER COUNTER
// ==========================================

function updateOnlineCount(count) {

    const total = Number(count);

    if (
        !Number.isInteger(total) ||
        total < 0
    ) {
        console.warn("Invalid online count:", count);
        return;
    }

    if (onlineUsersElement) {

        onlineUsersElement.textContent = total;

    }

    console.log(
        "Gomingle online users:",
        total
    );

}


// Listen for real-time count from backend

socket.on("onlineCount", function(count) {

    updateOnlineCount(count);

});


// ==========================================
// INITIALIZE CAMERA AND MICROPHONE
// ==========================================

async function initMedia() {

    try {

        localStream =
            await navigator.mediaDevices.getUserMedia({

                video: {

                    width: { ideal: 1280 },

                    height: { ideal: 720 },

                    facingMode: "user"

                },

                audio: {

                    echoCancellation: true,

                    noiseSuppression: true

                }

            });

        if (localVideo) {

            localVideo.srcObject = localStream;

            localVideo.muted = true;

        }

        // Apply current microphone/camera state.

        localStream.getAudioTracks().forEach(track => {

            track.enabled = micOn;

        });

        localStream.getVideoTracks().forEach(track => {

            track.enabled = camOn;

        });

        console.log("Camera and microphone ready");

    } catch (err) {

        console.error(
            "Camera/microphone error:",
            err
        );

        showStatus(
            "Please allow camera and microphone access."
        );

    }

}


// Start camera and microphone

initMedia();


// ==========================================
// CLEANUP PEER CONNECTION
// ==========================================

function cleanupPeer() {

    if (pc) {

        pc.ontrack = null;

        pc.onicecandidate = null;

        pc.onconnectionstatechange = null;

        pc.oniceconnectionstatechange = null;

        pc.onnegotiationneeded = null;

        pc.close();

        pc = null;

    }

    iceCandidateQueue = [];

    makingOffer = false;

    ignoreOffer = false;

}


// ==========================================
// CREATE WEBRTC CONNECTION
// ==========================================

function createPeerConnection() {

    cleanupPeer();

    if (!localStream) {

        showStatus(
            "Camera or microphone is not ready."
        );

        return false;

    }

    pc = new RTCPeerConnection(iceConfig);

    // Add local media tracks.

    localStream.getTracks().forEach(track => {

        pc.addTrack(track, localStream);

    });


    // Receive remote video/audio.

    pc.ontrack = function(event) {

        if (
            remoteVideo &&
            event.streams &&
            event.streams[0]
        ) {

            remoteVideo.srcObject =
                event.streams[0];

        }

    };


    // Send ICE candidates.

    pc.onicecandidate = function(event) {

        if (event.candidate) {

            socket.emit("signal", {

                type: "candidate",

                candidate: event.candidate

            });

        }

    };


    // ICE connection state.

    pc.oniceconnectionstatechange = function() {

        if (!pc) return;

        console.log(
            "ICE State:",
            pc.iceConnectionState
        );

        if (
            pc.iceConnectionState === "failed" &&
            isInitiator
        ) {

            doOffer(true);

        }

    };


    // WebRTC connection state.

    pc.onconnectionstatechange = function() {

        if (!pc) return;

        console.log(
            "Connection State:",
            pc.connectionState
        );

        if (pc.connectionState === "connected") {

            showStatus("Connected!");

        }

        if (pc.connectionState === "failed") {

            showStatus(
                "Connection failed. Press Next."
            );

        }

        if (pc.connectionState === "disconnected") {

            showStatus(
                "Peer disconnected."
            );

        }

    };

    return true;

}


// ==========================================
// CREATE WEBRTC OFFER
// ==========================================

async function doOffer(iceRestart = false) {

    if (!pc) return;

    const currentPc = pc;

    try {

        makingOffer = true;

        const offer =
            await currentPc.createOffer({

                offerToReceiveVideo: true,

                offerToReceiveAudio: true,

                iceRestart: !!iceRestart

            });

        if (
            pc !== currentPc ||
            currentPc.signalingState !== "stable"
        ) {

            return;

        }

        await currentPc.setLocalDescription(offer);

        if (pc !== currentPc) return;

        socket.emit(
            "signal",
            currentPc.localDescription
        );

    } catch (error) {

        console.error(
            "WebRTC offer error:",
            error
        );

    } finally {

        makingOffer = false;

    }

}


// ==========================================
// PROCESS QUEUED ICE CANDIDATES
// ==========================================

async function flushICEQueue() {

    if (!pc) return;

    const currentPc = pc;

    const pendingCandidates = [
        ...iceCandidateQueue
    ];

    iceCandidateQueue = [];

    for (const candidate of pendingCandidates) {

        if (pc !== currentPc) return;

        try {

            await currentPc.addIceCandidate(
                new RTCIceCandidate(candidate)
            );

        } catch (error) {

            console.warn(
                "ICE candidate error:",
                error
            );

        }

    }

}


// ==========================================
// SOCKET CONNECTION EVENTS
// ==========================================

socket.on("connect", function() {

    console.log(
        "Gomingle Socket Connected:",
        socket.id
    );

    showStatus("Server connected");

});


socket.on("connect_error", function(error) {

    console.error(
        "Socket connection error:",
        error.message
    );

    showStatus("Connecting to server...");

});


socket.on("disconnect", function(reason) {

    console.log(
        "Socket disconnected:",
        reason
    );

    cleanupPeer();

    if (remoteVideo) {

        remoteVideo.srcObject = null;

    }

    if (onlineUsersElement) {

        onlineUsersElement.textContent = "—";

    }

    showStatus(
        "Connection lost. Reconnecting..."
    );

});


// ==========================================
// WAITING FOR MATCH
// ==========================================

socket.on("waiting", function() {

    showStatus("Waiting for a match...");

});


// ==========================================
// MATCHED WITH STRANGER
// ==========================================

socket.on("matched", function(data) {

    isInitiator = !!data.initiator;

    console.log(
        "Matched. Initiator:",
        isInitiator
    );

    showStatus(
        "Matched! Connecting..."
    );

    const created = createPeerConnection();

    if (!created) return;

    if (isInitiator) {

        doOffer(false);

    }

});


// ==========================================
// WEBRTC SIGNALING
// ==========================================

socket.on("signal", async function(data) {

    if (!pc) return;

    const currentPc = pc;

    try {

        // Handle offer.

        if (data.type === "offer") {

            const collision =
                makingOffer ||
                currentPc.signalingState !== "stable";

            ignoreOffer =
                isInitiator && collision;

            if (ignoreOffer) {

                console.warn(
                    "Offer collision ignored"
                );

                return;

            }

            await currentPc.setRemoteDescription(
                new RTCSessionDescription(data)
            );

            if (pc !== currentPc) return;

            await flushICEQueue();

            await currentPc.setLocalDescription(
                await currentPc.createAnswer()
            );

            if (pc !== currentPc) return;

            socket.emit(
                "signal",
                currentPc.localDescription
            );

        }

        // Handle answer.

        else if (data.type === "answer") {

            if (
                currentPc.signalingState !==
                "have-local-offer"
            ) {

                console.warn(
                    "Unexpected answer:",
                    currentPc.signalingState
                );

                return;

            }

            await currentPc.setRemoteDescription(
                new RTCSessionDescription(data)
            );

            if (pc !== currentPc) return;

            await flushICEQueue();

        }

        // Handle ICE candidate.

        else if (data.candidate) {

            if (currentPc.remoteDescription) {

                try {

                    await currentPc.addIceCandidate(
                        new RTCIceCandidate(
                            data.candidate
                        )
                    );

                } catch (error) {

                    console.warn(
                        "ICE candidate rejected:",
                        error
                    );

                }

            } else {

                iceCandidateQueue.push(
                    data.candidate
                );

            }

        }

    } catch (error) {

        console.error(
            "WebRTC signaling error:",
            error
        );

    }

});


// ==========================================
// RECEIVE CHAT MESSAGE
// ==========================================

socket.on("chat", function(message) {

    if (!messages) return;

    messages.innerHTML +=

        "<div><b>Stranger:</b> " +

        escapeHtml(message) +

        "</div>";

    scrollMessagesToBottom();

});


// ==========================================
// STRANGER DISCONNECTED
// ==========================================

socket.on("peer-disconnected", function() {

    showStatus(
        "Stranger left. Press Next."
    );

    cleanupPeer();

    if (remoteVideo) {

        remoteVideo.srcObject = null;

    }

});


// ==========================================
// REPORT AND BAN EVENTS
// ==========================================

socket.on("reported", function() {

    alert(
        "You were reported on " + APP_NAME
    );

});


socket.on("banned", function() {

    alert(
        "You are banned from " + APP_NAME
    );

    cleanupPeer();

    socket.disconnect();

});


// ==========================================
// SEND CHAT MESSAGE
// ==========================================

function send() {

    const input =
        document.getElementById("text");

    if (!input || !messages) return;

    const message = input.value.trim();

    if (!message) return;

    if (!socket.connected) {

        showStatus(
            "Server disconnected. Please reconnect."
        );

        return;

    }

    messages.innerHTML +=

        "<div><b>You:</b> " +

        escapeHtml(message) +

        "</div>";

    socket.emit("chat", message);

    input.value = "";

    scrollMessagesToBottom();

}


// ==========================================
// TOGGLE MICROPHONE
// ==========================================

function toggleMic() {

    micOn = !micOn;

    const track =
        localStream &&
        localStream.getAudioTracks()[0];

    if (track) {

        track.enabled = micOn;

    }

    if (micBtn) {

        micBtn.classList.toggle(
            "muted",
            !micOn
        );

        micBtn.innerHTML = micOn
            ? '<i class="fa-solid fa-microphone"></i>'
            : '<i class="fa-solid fa-microphone-slash"></i>';

        micBtn.setAttribute(
            "aria-label",
            micOn ? "Mute microphone" : "Unmute microphone"
        );

    }

    showStatus(
        micOn
            ? "Microphone enabled"
            : "Microphone muted"
    );

}


// ==========================================
// TOGGLE CAMERA
// ==========================================

function toggleCam() {

    camOn = !camOn;

    const track =
        localStream &&
        localStream.getVideoTracks()[0];

    if (track) {

        track.enabled = camOn;

    }

    if (camBtn) {

        camBtn.classList.toggle(
            "off",
            !camOn
        );

        camBtn.innerHTML = camOn
            ? '<i class="fa-solid fa-video"></i>'
            : '<i class="fa-solid fa-video-slash"></i>';

        camBtn.setAttribute(
            "aria-label",
            camOn ? "Turn camera off" : "Turn camera on"
        );

    }

    showStatus(
        camOn
            ? "Camera enabled"
            : "Camera disabled"
    );

}


// ==========================================
// REPORT USER
// ==========================================

function report() {

    const confirmed = confirm(
        "Report this user?"
    );

    if (!confirmed) return;

    socket.emit("report");

    showStatus(
        "Report submitted"
    );

    next();

}


// ==========================================
// NEXT / SKIP STRANGER
// ==========================================

function next() {

    cleanupPeer();

    if (remoteVideo) {

        remoteVideo.srcObject = null;

    }

    if (messages) {

        messages.innerHTML = "";

    }

    if (!socket.connected) {

        showStatus(
            "Server disconnected. Reconnecting..."
        );

        socket.connect();

        return;

    }

    socket.emit("next");

    showStatus(
        "Finding next match..."
    );

}


// ==========================================
// ESCAPE HTML FOR CHAT SAFETY
// ==========================================

function escapeHtml(str) {

    return String(str)

        .replaceAll("&", "&amp;")

        .replaceAll("<", "&lt;")

        .replaceAll(">", "&gt;")

        .replaceAll('"', "&quot;")

        .replaceAll("'", "&#039;");

}


// ==========================================
// AUTO SCROLL CHAT MESSAGES
// ==========================================

function scrollMessagesToBottom() {

    if (messages) {

        messages.scrollTop =
            messages.scrollHeight;

    }

}


// ==========================================
// STATUS NOTIFICATION
// ==========================================

function showStatus(text) {

    const statusBar =
        document.getElementById("statusBar");

    if (statusBar) {

        statusBar.textContent = text;

        statusBar.style.display = "block";

        clearTimeout(statusBar._timer);

        statusBar._timer = setTimeout(function() {

            statusBar.style.display = "none";

        }, 3000);

        return;

    }

    console.log(
        "Gomingle Status:",
        text
    );

}


// ==========================================
// PAGE CLEANUP
// ==========================================

window.addEventListener(
    "pagehide",
    function() {

        cleanupPeer();

        if (localStream) {

            localStream.getTracks().forEach(
                track => track.stop()
            );

        }

    }
);


// ==========================================
// GOMINGLE APP INITIALIZED
// ==========================================

console.log(
    "Gomingle video chat initialized"
);
