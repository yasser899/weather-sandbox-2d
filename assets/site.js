/* WCS2D Official Site — Fluid Liquid Glass Interactions */
(function () {
  "use strict";

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Interactive specular light reflection on glass surfaces
  if (!reducedMotion) {
    document.querySelectorAll(".glass-interactive").forEach((el) => {
      el.addEventListener("pointermove", (e) => {
        const rect = el.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const x = ((e.clientX - rect.left) / rect.width) * 100;
        const y = ((e.clientY - rect.top) / rect.height) * 100;
        el.style.setProperty("--mx", x.toFixed(1) + "%");
        el.style.setProperty("--my", y.toFixed(1) + "%");
      }, { passive: true });
    });
  }

  // Smooth scroll reveal (never leaves sections hidden on fast scroll jumps)
  const reveals = Array.from(document.querySelectorAll(".reveal"));
  if (!reducedMotion && "IntersectionObserver" in window && reveals.length) {
    const showVisible = () => {
      const vh = window.innerHeight || document.documentElement.clientHeight;
      reveals.forEach((el) => {
        if (el.classList.contains("is-visible")) return;
        const r = el.getBoundingClientRect();
        if (r.top < vh * 0.98) {
          el.classList.add("is-visible");
        }
      });
    };
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.01, rootMargin: "0px 0px 40px 0px" }
    );
    reveals.forEach((el) => io.observe(el));
    window.addEventListener("scroll", showVisible, { passive: true });
    showVisible();
  } else {
    reveals.forEach((el) => el.classList.add("is-visible"));
  }

  // Glass Lightbox for the 4 genuine screenshots
  const lightbox = document.getElementById("lightbox");
  const lightboxImg = document.getElementById("lightboxImg");
  const lightboxTitle = document.getElementById("lightboxTitle");
  const lightboxCaption = document.getElementById("lightboxCaption");
  const lightboxClose = document.getElementById("lightboxClose");

  function openLightbox(card) {
    if (!lightbox || !lightboxImg) return;
    const img = card.querySelector("img");
    const h3 = card.querySelector("h3");
    const p = card.querySelector("p");
    if (!img) return;
    lightboxImg.src = img.currentSrc || img.src;
    lightboxImg.alt = img.alt || "";
    if (lightboxTitle) lightboxTitle.textContent = h3 ? h3.textContent : "WCS2D";
    if (lightboxCaption) lightboxCaption.textContent = p ? p.textContent : "";
    lightbox.classList.add("is-open");
    lightbox.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    if (lightboxClose) lightboxClose.focus();
  }

  function closeLightbox() {
    if (!lightbox) return;
    lightbox.classList.remove("is-open");
    lightbox.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
  }

  document.querySelectorAll(".shot-card").forEach((card) => {
    const btn = card.querySelector(".shot-button");
    if (btn) btn.addEventListener("click", () => openLightbox(card));
  });

  if (lightboxClose) lightboxClose.addEventListener("click", closeLightbox);
  if (lightbox) {
    lightbox.addEventListener("click", (e) => {
      if (e.target === lightbox) closeLightbox();
    });
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && lightbox && lightbox.classList.contains("is-open")) {
      closeLightbox();
    }
  });
})();
