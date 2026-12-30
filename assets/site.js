/* WCS2D Official Website Controls */
(function () {
  "use strict";

  // Mobile navigation toggle
  const navToggle = document.getElementById("navToggle");
  const siteNav = document.getElementById("siteNav");
  if (navToggle && siteNav) {
    navToggle.addEventListener("click", () => {
      const open = siteNav.classList.toggle("is-open");
      navToggle.setAttribute("aria-expanded", String(open));
    });
    siteNav.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => {
        siteNav.classList.remove("is-open");
        navToggle.setAttribute("aria-expanded", "false");
      });
    });
  }

  // Embedded PLAY ONLINE simulator controller
  const playerShell = document.getElementById("playerShell");
  const playerFrame = document.getElementById("playerFrame");
  const playerCover = document.getElementById("playerCover");
  const playerStatus = document.getElementById("playerStatus");
  const playerStatusText = document.getElementById("playerStatusText");
  const launchBtn = document.getElementById("launchSimBtn");
  const reloadBtn = document.getElementById("reloadSimBtn");
  const fullscreenBtn = document.getElementById("fullscreenSimBtn");
  const GAME_URL = "play.html";
  let isLoaded = false;

  function loadSimulator() {
    if (!playerFrame) return;
    if (!isLoaded) {
      playerFrame.src = GAME_URL;
      playerFrame.classList.add("is-loaded");
      if (playerCover) playerCover.classList.add("is-hidden");
      if (playerStatus) playerStatus.classList.add("is-live");
      if (playerStatusText) playerStatusText.textContent = "Simulation Live — WebGL2";
      if (reloadBtn) reloadBtn.disabled = false;
      isLoaded = true;
    }
    try {
      playerFrame.focus();
    } catch (_) {}
  }

  if (launchBtn) {
    launchBtn.addEventListener("click", loadSimulator);
  }

  // Any hero / nav CTA marked with data-launch-sim scrolls smoothly and starts the embedded engine
  document.querySelectorAll("[data-launch-sim]").forEach((el) => {
    el.addEventListener("click", () => {
      loadSimulator();
    });
  });

  if (reloadBtn && playerFrame) {
    reloadBtn.addEventListener("click", () => {
      if (!isLoaded) {
        loadSimulator();
        return;
      }
      playerFrame.src = GAME_URL + "?t=" + Date.now();
    });
  }

  // Fullscreen API + mobile fallback
  function isFullscreenActive() {
    return (
      document.fullscreenElement === playerShell ||
      document.webkitFullscreenElement === playerShell ||
      (playerShell && playerShell.classList.contains("is-pseudo-fullscreen"))
    );
  }

  function updateFullscreenLabel() {
    if (!fullscreenBtn) return;
    const active = isFullscreenActive();
    fullscreenBtn.setAttribute("aria-pressed", String(active));
    const span = fullscreenBtn.querySelector("span");
    if (span) span.textContent = active ? "Exit Fullscreen" : "Fullscreen";
  }

  function toggleFullscreen() {
    if (!playerShell) return;
    if (!isLoaded) loadSimulator();

    if (isFullscreenActive()) {
      if (document.exitFullscreen && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      } else if (document.webkitExitFullscreen && document.webkitFullscreenElement) {
        document.webkitExitFullscreen();
      }
      playerShell.classList.remove("is-pseudo-fullscreen");
      document.body.style.overflow = "";
      updateFullscreenLabel();
      return;
    }

    const req =
      playerShell.requestFullscreen ||
      playerShell.webkitRequestFullscreen ||
      playerShell.msRequestFullscreen;

    if (req) {
      Promise.resolve(req.call(playerShell))
        .then(updateFullscreenLabel)
        .catch(() => {
          playerShell.classList.add("is-pseudo-fullscreen");
          document.body.style.overflow = "hidden";
          updateFullscreenLabel();
        });
    } else {
      playerShell.classList.add("is-pseudo-fullscreen");
      document.body.style.overflow = "hidden";
      updateFullscreenLabel();
    }
  }

  if (fullscreenBtn) {
    fullscreenBtn.addEventListener("click", toggleFullscreen);
  }

  document.addEventListener("fullscreenchange", updateFullscreenLabel);
  document.addEventListener("webkitfullscreenchange", updateFullscreenLabel);

  // Gallery category filter
  const filterButtons = Array.from(document.querySelectorAll("[data-filter]"));
  const galleryItems = Array.from(document.querySelectorAll(".gallery-item"));

  filterButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const cat = btn.getAttribute("data-filter") || "all";
      filterButtons.forEach((b) => {
        const active = b === btn;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", String(active));
      });
      galleryItems.forEach((item) => {
        const itemCat = item.getAttribute("data-category") || "";
        item.hidden = cat !== "all" && itemCat !== cat;
      });
    });
  });

  // Lightbox viewer
  const lightbox = document.getElementById("lightbox");
  const lightboxImg = document.getElementById("lightboxImg");
  const lightboxCap = document.getElementById("lightboxCap");
  const lightboxCounter = document.getElementById("lightboxCounter");
  const lightboxClose = document.getElementById("lightboxClose");
  const lightboxPrev = document.getElementById("lightboxPrev");
  const lightboxNext = document.getElementById("lightboxNext");
  let activeIndex = -1;

  function visibleItems() {
    return galleryItems.filter((item) => !item.hidden);
  }

  function showLightboxItem(index) {
    const list = visibleItems();
    if (!list.length || !lightbox || !lightboxImg) return;
    activeIndex = (index + list.length) % list.length;
    const item = list[activeIndex];
    const thumbImg = item.querySelector("img");
    const title = item.querySelector("h3");
    const desc = item.querySelector("p");
    lightboxImg.src = thumbImg ? thumbImg.currentSrc || thumbImg.src : "";
    lightboxImg.alt = thumbImg ? thumbImg.alt : "";
    if (lightboxCap) {
      lightboxCap.textContent =
        (title ? title.textContent : "") +
        (desc ? " — " + desc.textContent : "");
    }
    if (lightboxCounter) {
      lightboxCounter.textContent = `${activeIndex + 1} / ${list.length}`;
    }
  }

  function openLightbox(item) {
    const list = visibleItems();
    const idx = list.indexOf(item);
    if (idx < 0 || !lightbox) return;
    lightbox.classList.add("is-open");
    lightbox.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    showLightboxItem(idx);
    if (lightboxClose) lightboxClose.focus();
  }

  function closeLightbox() {
    if (!lightbox) return;
    lightbox.classList.remove("is-open");
    lightbox.setAttribute("aria-hidden", "true");
    if (!playerShell || !playerShell.classList.contains("is-pseudo-fullscreen")) {
      document.body.style.overflow = "";
    }
  }

  galleryItems.forEach((item) => {
    const btn = item.querySelector(".gallery-thumb");
    if (btn) {
      btn.addEventListener("click", () => openLightbox(item));
    }
  });

  if (lightboxClose) lightboxClose.addEventListener("click", closeLightbox);
  if (lightboxPrev) {
    lightboxPrev.addEventListener("click", () => showLightboxItem(activeIndex - 1));
  }
  if (lightboxNext) {
    lightboxNext.addEventListener("click", () => showLightboxItem(activeIndex + 1));
  }
  if (lightbox) {
    lightbox.addEventListener("click", (e) => {
      if (e.target === lightbox) closeLightbox();
    });
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (lightbox && lightbox.classList.contains("is-open")) {
        closeLightbox();
      } else if (playerShell && playerShell.classList.contains("is-pseudo-fullscreen")) {
        toggleFullscreen();
      }
    } else if (lightbox && lightbox.classList.contains("is-open")) {
      if (e.key === "ArrowRight") showLightboxItem(activeIndex + 1);
      if (e.key === "ArrowLeft") showLightboxItem(activeIndex - 1);
    }
  });

  // Active nav highlight on scroll
  const navLinks = Array.from(document.querySelectorAll('.site-nav a[href^="#"]'));
  const observed = navLinks
    .map((a) => document.querySelector(a.getAttribute("href")))
    .filter(Boolean);

  if ("IntersectionObserver" in window && observed.length) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const id = "#" + entry.target.id;
            navLinks.forEach((a) => {
              a.classList.toggle("active", a.getAttribute("href") === id);
            });
          }
        });
      },
      { rootMargin: "-40% 0px -50% 0px" }
    );
    observed.forEach((sec) => io.observe(sec));
  }
})();
