package com.weathersandbox2d.app;

import android.content.res.AssetManager;

import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class LocalHttpServer {
    private static final String REMOTE_PAGES_BASE = "https://yasser899.github.io/weather-sandbox-2d/";

    private final AssetManager assets;
    private ServerSocket serverSocket;
    private ExecutorService pool;
    private volatile boolean running;
    private int port;

    public LocalHttpServer(AssetManager assets) {
        this.assets = assets;
    }

    public int start() throws IOException {
        serverSocket = new ServerSocket(0, 64, InetAddress.getByName("127.0.0.1"));
        port = serverSocket.getLocalPort();
        running = true;
        pool = Executors.newCachedThreadPool();
        Thread acceptThread = new Thread(() -> {
            while (running) {
                try {
                    Socket client = serverSocket.accept();
                    pool.execute(() -> handleClient(client));
                } catch (IOException ignored) {
                    if (!running) break;
                }
            }
        }, "WeatherSandboxHttpServer");
        acceptThread.setDaemon(true);
        acceptThread.start();
        return port;
    }

    public void stop() {
        running = false;
        try {
            if (serverSocket != null) serverSocket.close();
        } catch (IOException ignored) {}
        if (pool != null) pool.shutdownNow();
    }

    public int getPort() {
        return port;
    }

    private void handleClient(Socket socket) {
        try (Socket s = socket) {
            s.setSoTimeout(15000);
            BufferedReader reader = new BufferedReader(
                    new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
            String requestLine = reader.readLine();
            if (requestLine == null || requestLine.isEmpty()) return;

            String[] parts = requestLine.split(" ");
            if (parts.length < 2) return;
            String method = parts[0];
            String rawTarget = parts[1];

            // Drain headers
            String line;
            while ((line = reader.readLine()) != null && !line.isEmpty()) {
                // ignore
            }

            String pathOnly = rawTarget;
            int q = pathOnly.indexOf('?');
            if (q >= 0) pathOnly = pathOnly.substring(0, q);
            pathOnly = URLDecoder.decode(pathOnly, "UTF-8");
            if (pathOnly.equals("/") || pathOnly.isEmpty()) {
                pathOnly = "/index.html";
            }
            while (pathOnly.startsWith("/")) {
                pathOnly = pathOnly.substring(1);
            }

            // Prevent path traversal
            if (pathOnly.contains("..")) {
                sendSimple(s.getOutputStream(), 403, "Forbidden", "Forbidden");
                return;
            }

            String assetPath = "www/" + pathOnly;
            OutputStream out = s.getOutputStream();

            try (InputStream is = assets.open(assetPath)) {
                byte[] data = readAllBytes(is);
                String mime = guessMime(pathOnly);
                String headers = "HTTP/1.1 200 OK\r\n"
                        + "Content-Type: " + mime + "\r\n"
                        + "Content-Length: " + data.length + "\r\n"
                        + "Access-Control-Allow-Origin: *\r\n"
                        + "Cache-Control: no-cache\r\n"
                        + "Connection: close\r\n\r\n";
                out.write(headers.getBytes(StandardCharsets.UTF_8));
                if (!"HEAD".equalsIgnoreCase(method)) {
                    out.write(data);
                }
                out.flush();
            } catch (IOException notFound) {
                // Redirect large unbundled preset save chunks to GitHub Pages if online
                if (pathOnly.startsWith("saves/")) {
                    String location = REMOTE_PAGES_BASE + encodePathSegments(pathOnly);
                    String headers = "HTTP/1.1 302 Found\r\n"
                            + "Location: " + location + "\r\n"
                            + "Access-Control-Allow-Origin: *\r\n"
                            + "Content-Length: 0\r\n"
                            + "Connection: close\r\n\r\n";
                    out.write(headers.getBytes(StandardCharsets.UTF_8));
                    out.flush();
                } else {
                    sendSimple(out, 404, "Not Found", "Not Found: " + pathOnly);
                }
            }
        } catch (IOException ignored) {
        }
    }

    private static String encodePathSegments(String path) {
        return path.replace(" ", "%20");
    }

    private static byte[] readAllBytes(InputStream is) throws IOException {
        BufferedInputStream bis = new BufferedInputStream(is, 32768);
        ByteArrayOutputStream baos = new ByteArrayOutputStream(32768);
        byte[] buf = new byte[32768];
        int n;
        while ((n = bis.read(buf)) != -1) {
            baos.write(buf, 0, n);
        }
        return baos.toByteArray();
    }

    private static void sendSimple(OutputStream out, int code, String reason, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        String headers = "HTTP/1.1 " + code + " " + reason + "\r\n"
                + "Content-Type: text/plain; charset=utf-8\r\n"
                + "Content-Length: " + bytes.length + "\r\n"
                + "Connection: close\r\n\r\n";
        out.write(headers.getBytes(StandardCharsets.UTF_8));
        out.write(bytes);
        out.flush();
    }

    private static String guessMime(String path) {
        String p = path.toLowerCase(Locale.US);
        if (p.endsWith(".html") || p.endsWith(".htm")) return "text/html; charset=utf-8";
        if (p.endsWith(".js")) return "application/javascript; charset=utf-8";
        if (p.endsWith(".css")) return "text/css; charset=utf-8";
        if (p.endsWith(".json")) return "application/json; charset=utf-8";
        if (p.endsWith(".glsl") || p.endsWith(".vert") || p.endsWith(".frag")) return "text/plain; charset=utf-8";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".ico")) return "image/x-icon";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".m4a")) return "audio/mp4";
        if (p.endsWith(".mp3")) return "audio/mpeg";
        if (p.endsWith(".wav")) return "audio/wav";
        return "application/octet-stream";
    }
}
