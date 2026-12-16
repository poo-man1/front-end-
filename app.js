// =============================================
// GOMINGLE - REPAIRED APP.JS
// Random Video Chat + Text Chat + Online Count
// =============================================


// =============================================
// 1. BRAND AND SERVER SETTINGS
// =============================================

const APP_NAME = "Gomingle";

const SERVER_URL = "https://gaaji-server.onrender.com";


// =============================================
// 2. SOCKET.IO CONNECTION
// =============================================

const socket = io(SERVER_URL, {

    transports: ["polling", "websocket"],

    reconnection: true,

    reconnectionAttempts: Infinity,

    reconnectionDelay: 2000,

    reconnectionDelayMax: 10000,

    timeout: 25000

});


// =============================================
// 3. HTML ELEMENTS
// =============================================

const localVideo = document.getElementById("local");

const remoteVideo = document.getElementById("remote");

const messages = document.getElementById("messages");

const onlineUsersElement =
    document.getElementById("onlineUsers");

const micBtn = document.getElementById("micBtn");

const camBtn = document.getElementById("camBtn");


// =============================================
// 4. WEBRTC VARIABLES
// =============================================

let pc = null;

let localStream = null;

let micOn = true;

let camOn = true;

let isInitiator = false;

let makingOffer = false;

let ignoreOffer = false;

let iceCandidateQueue = [];

let mediaReady = false;

let matchGeneration = 0;

let activeMatchGeneration = 0;


// =============================================
// 5. ICE SERVER CONFIGURATION
// =============================================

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

    ],

    iceCandidatePoolSize: 10

};


// =============================================
// 6. ONLINE USER COUNTER
// =============================================

socket.on("onlineCount", function(count) {

    const total = Number(count);

    if (
        Number.isInteger(total) &&
        total >= 0
    ) {

        if (onlineUsersElement) {

            onlineUsersElement.textContent = total;

        }

        console.log(
            "Gomingle online users:",
            total
        );

    }

});


// =============================================
// 7. INITIALIZE CAMERA AND MICROPHONE
// =============================================

async function initMedia() {

    try {

        showStatus("Starting camera and microphone...");

        localStream =
            await navigator.mediaDevices.getUserMedia({

                video: {

                    width: { ideal: 1280 },

                    height: { ideal: 720 },

                    facingMode: "user"

                },

                audio: {

                    echoCancellation: true,

                    noiseSuppression: true,

                    autoGainControl: true

                }

            });

        if (localVideo) {

            localVideo.srcObject = localStream;

            localVideo.muted = true;

            localVideo.playsInline = true;

            localVideo.play().catch(function(error) {

                console.warn(
                    "Local video playback:",
                    error
                );

            });

        }

        mediaReady = true;

        localStream.getAudioTracks().forEach(function(track) {

            track.enabled = micOn;

        });

        localStream.getVideoTracks().forEach(function(track) {

            track.enabled = camOn;

        });

        console.log("Camera and microphone ready");

        showStatus("Camera ready. Looking for a match...");

        return true;

    } catch (error) {

        mediaReady = false;

        console.error(
            "Camera/microphone error:",
            error
        );

        showStatus(
            "Camera or microphone permission required."
        );

        return false;

    }

}


// =============================================
// 8. CLEANUP WEBRTC CONNECTION
// =============================================

function cleanupPeer() {

    matchGeneration++;

    if (pc) {

        const oldPc = pc;

        pc = null;

        oldPc.ontrack = null;

        oldPc.onicecandidate = null;

        oldPc.onconnectionstatechange = null;

        oldPc.oniceconnectionstatechange = null;

        oldPc.onnegotiationneeded = null;

        try {

            oldPc.close();

        } catch (error) {

            console.warn(
                "Peer cleanup:",
                error
            );

        }

    }

    iceCandidateQueue = [];

    makingOffer = false;

    ignoreOffer = false;

    if (remoteVideo) {

        remoteVideo.srcObject = null;

    }

}


// =============================================
// 9. CREATE PEER CONNECTION
// =============================================

function createPeerConnection() {

    if (!mediaReady || !localStream) {

        console.warn("Media not ready");

        showStatus(
            "Camera is not ready. Please allow access."
        );

        return false;

    }

    cleanupPeer();

    activeMatchGeneration = matchGeneration;

    const currentGeneration = activeMatchGeneration;

    const newPc = new RTCPeerConnection(iceConfig);

    pc = newPc;

    // Add camera and microphone tracks.

    localStream.getTracks().forEach(function(track) {

        newPc.addTrack(track, localStream);

    });


    // Receive stranger video/audio.

    newPc.ontrack = function(event) {

        if (
            pc !== newPc ||
            currentGeneration !== activeMatchGeneration
        ) {
            return;
        }

        if (remoteVideo && event.streams[0]) {

            remoteVideo.srcObject = event.streams[0];

            remoteVideo.autoplay = true;

            remoteVideo.playsInline = true;

            remoteVideo.play().catch(function(error) {

                console.warn(
                    "Remote video playback:",
                    error
                );

            });

        }

    };


    // Send ICE candidates to signaling server.

    newPc.onicecandidate = function(event) {

        if (pc !== newPc) return;

        if (event.candidate) {

            socket.emit("signal", {

                type: "candidate",

                candidate: event.candidate

            });

        }

    };


    // ICE connection monitoring.

    newPc.oniceconnectionstatechange = function() {

        if (pc !== newPc) return;

        console.log(
            "ICE state:",
            newPc.iceConnectionState
        );

        if (
            newPc.iceConnectionState === "failed" &&
            isInitiator
        ) {

            doOffer(true);

        }

    };


    // WebRTC connection monitoring.

    newPc.onconnectionstatechange = function() {

        if (pc !== newPc) return;

        console.log(
            "Connection state:",
            newPc.connectionState
        );

        switch (newPc.connectionState) {

            case "connected":

                showStatus("Connected! Say hello.");

                break;

            case "connecting":

                showStatus("Connecting to stranger...");

                break;

            case "disconnected":

                showStatus("Connection interrupted.");

                break;

            case "failed":

                showStatus(
                    "Connection failed. Press Next."
                );

                break;

        }

    };

    return true;

}


// =============================================
// 10. CREATE WEBRTC OFFER
// =============================================

async function doOffer(iceRestart = false) {

    if (!pc) return;

    const currentPc = pc;

    try {

        makingOffer = true;

        const offer = await currentPc.createOffer({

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

        console.log("WebRTC offer sent");

    } catch (error) {

        console.error(
            "Offer error:",
            error
        );

    } finally {

        makingOffer = false;

    }

}


// =============================================
// 11. PROCESS QUEUED ICE CANDIDATES
// =============================================

async function flushICEQueue() {

    if (!pc) return;

    const currentPc = pc;

    const pending = [...iceCandidateQueue];

    iceCandidateQueue = [];

    for (const candidate of pending) {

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


// =============================================
// 12. SOCKET CONNECTION EVENTS
// =============================================

socket.on("connect", function() {

    console.log(
        "Socket connected:",
        socket.id
    );

    showStatus("Connected to Gomingle server");

});


socket.on("connect_error", function(error) {

    console.error(
        "Server connection error:",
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

    if (onlineUsersElement) {

        onlineUsersElement.textContent = "—";

    }

    showStatus("Server disconnected. Reconnecting...");

});


// =============================================
// 13. WAITING FOR MATCH
// =============================================

socket.on("waiting", function() {

    console.log("Waiting for stranger");

    showStatus("Waiting for a match...");

});


// =============================================
// 14. MATCHED WITH STRANGER
// =============================================

socket.on("matched", async function(data) {

    isInitiator = !!data.initiator;

    console.log(
        "Matched! Initiator:",
        isInitiator
    );

    showStatus("Matched! Connecting...");

    // Wait for camera initialization if needed.

    if (!mediaReady) {

        const ready = await mediaPromise;

        if (!ready) {

            showStatus(
                "Camera permission required for video chat."
            );

            return;

        }

    }

    if (!socket.connected) return;

    const created = createPeerConnection();

    if (!created) return;

    if (isInitiator) {

        await doOffer(false);

    }

});


// =============================================
// 15. WEBRTC SIGNALING
// =============================================

socket.on("signal", async function(data) {

    if (!pc || !data) return;

    const currentPc = pc;

    try {

        // Receive offer.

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

            const answer = await currentPc.createAnswer();

            if (pc !== currentPc) return;

            await currentPc.setLocalDescription(answer);

            if (pc !== currentPc) return;

            socket.emit(
                "signal",
                currentPc.localDescription
            );

            console.log("WebRTC answer sent");

        }

        // Receive answer.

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

            console.log("WebRTC answer received");

        }

        // Receive ICE candidate.

        else if (data.candidate) {

            if (currentPc.remoteDescription) {

                try {

                    await currentPc.addIceCandidate(
                        new RTCIceCandidate(data.candidate)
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
            "Signaling error:",
            error
        );

    }

});


// =============================================
// 16. RECEIVE CHAT MESSAGE
// =============================================

socket.on("chat", function(message) {

    if (!messages) return;

    messages.innerHTML +=

        "<div><b>Stranger:</b> " +

        escapeHtml(message) +

        "</div>";

    scrollMessagesToBottom();

});


// =============================================
// 17. STRANGER DISCONNECTED
// =============================================

socket.on("peer-disconnected", function() {

    console.log("Stranger disconnected");

    showStatus("Stranger left. Press Next.");

    cleanupPeer();

});


// =============================================
// 18. REPORT AND BAN EVENTS
// =============================================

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


// =============================================
// 19. SEND CHAT MESSAGE
// =============================================

function send() {

    const input = document.getElementById("text");

    if (!input || !messages) return;

    const message = input.value.trim();

    if (!message) return;

    if (!socket.connected) {

        showStatus("Server disconnected.");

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


// =============================================
// 20. TOGGLE MICROPHONE
// =============================================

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

    }

    showStatus(
        micOn ? "Microphone enabled" : "Microphone muted"
    );

}


// =============================================
// 21. TOGGLE CAMERA
// =============================================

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

    }

    showStatus(
        camOn ? "Camera enabled" : "Camera disabled"
    );

}


// =============================================
// 22. REPORT STRANGER
// =============================================

function report() {

    if (!socket.connected) {

        showStatus("Server disconnected.");

        return;

    }

    if (confirm("Report this user?")) {

        socket.emit("report");

        next();

        showStatus("Report submitted");

    }

}


// =============================================
// 23. NEXT / SKIP STRANGER
// =============================================

function next() {

    cleanupPeer();

    if (messages) {

        messages.innerHTML = "";

    }

    if (!socket.connected) {

        showStatus("Reconnecting to server...");

        socket.connect();

        return;

    }

    socket.emit("next");

    showStatus("Finding next match...");

}


// =============================================
// 24. ESCAPE HTML
// =============================================

function escapeHtml(str) {

    return String(str)

        .replaceAll("&", "&amp;")

        .replaceAll("<", "&lt;")

        .replaceAll(">", "&gt;")

        .replaceAll('"', "&quot;")

        .replaceAll("'", "&#039;");

}


// =============================================
// 25. SCROLL CHAT TO BOTTOM
// =============================================

function scrollMessagesToBottom() {

    if (messages) {

        messages.scrollTop = messages.scrollHeight;

    }

}


// =============================================
// 26. STATUS NOTIFICATIONS
// =============================================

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

    console.log("Gomingle:", text);

}


// =============================================
// 27. INITIALIZE MEDIA
// =============================================

// Keep the initialization promise so matching
// can wait for camera/microphone permissions.

const mediaPromise = initMedia();


// =============================================
// 28. CLEANUP WHEN LEAVING
// =============================================

window.addEventListener("pagehide", function() {

    cleanupPeer();

    if (localStream) {

        localStream.getTracks().forEach(function(track) {

            track.stop();

        });

    }

});


// =============================================
// APP READY
// =============================================

console.log("Gomingle app.js initialized");
