> **Status: aspirational proposal — NOT implemented.** Nothing in this document reflects the
> current architecture (see TECH_DEBT.md §13). Today, quiz content is served as JSON to the
> client; answers are masked server-side for non-owners (`correctAnswer` is stripped), but the
> questions themselves are visible in DevTools. If content protection becomes a requirement,
> treat the plan below as a starting-point design discussion, not a spec — including its
> latency and accessibility trade-offs.

Architecture Overview
To secure questions using DRM, you must convert the React content into a video file (.mp4 or .m3u8) before it reaches the client, then stream it using an encrypted protocol. 

Server-Side Video Generation: Use a headless browser or rendering engine on the server (e.g., Remotion, Puppeteer, or FFmpeg) to convert the text/question React components into video files.
Remotion: Allows you to write videos using React code. You can trigger a render on the server (via AWS Lambda or a dedicated container) to generate an MP4 from your question component.
Process: The server takes the question data $\rightarrow$ Renders it to video $\rightarrow$ Stores the encrypted video $\rightarrow$ Serves it via a secure stream. 
DRM Implementation: Once the content is a video, apply industry-standard DRM to prevent downloading and screen recording.
Encryption: Use AES-128 encryption for HLS streams or integrate Widevine (Google), FairPlay (Apple), and PlayReady (Microsoft) for high-security requirements.
Next.js Integration: Use libraries like @raqemi/video-drm or services like Mux, Cloudflare Stream, or AWS MediaConvert to handle the encryption and license key exchange automatically. 
Implementation Steps
1. Generate Video from React Components Since browsers cannot capture the viewport to create a video file client-side, you must use Remotion on the server. 

Define your question UI as a Remotion composition.
Trigger a server-side render (e.g., via an API route in Next.js calling a Lambda function) to output an .mp4 or .m3u8 file.
Note: This introduces a delay; for real-time questions, you may need to pre-generate videos or use a fast rendering cluster.
2. Secure Streaming with DRM Serve the generated video using a secure player that enforces DRM licenses.

Package: Install @raqemi/video-drm or use a managed service.
Configuration: Enable preventScreenCapture, blockDevTools, and applyWatermark in the DRM initialization. 
License Server: Implement an API route (e.g., /api/license) that validates the user's session before issuing a decryption key. If the user is unauthorized, the video remains encrypted and unplayable.
3. Client-Side Player Use a DRM-compatible player in your Next.js app to consume the stream.

Standard <video> tags do not support DRM directly; use Shaka Player, Video.js, or the player component provided by your DRM library. 
The player requests a license token from your server; upon validation, it decrypts and plays the video stream. 
Limitations & Trade-offs
Latency: Converting text to video is computationally expensive and not instantaneous. It is unsuitable for highly dynamic, real-time quizzes unless pre-rendered.
Accessibility: Video content is less accessible to screen readers and search engines compared to HTML text. You must provide transcripts or alternative text paths for compliance.
Security Reality: While DRM prevents direct file downloads and automated scraping, analog holes (e.g., pointing a phone camera at the screen) cannot be prevented by any software. 