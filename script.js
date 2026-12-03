/* ==========================================================================
   Sweet Crumbs — page behaviours
   --------------------------------------------------------------------------
   Design notes (SOLID):

   - Single responsibility
     Each behaviour does exactly one job: revealing sections, tracking the sticky
     header, toggling the mobile menu, running the accordion, or opening the
     checkout dialog. Nothing reaches into another behaviour's DOM.

   - Open / closed
     `createApp` boots whatever behaviour factories it is given. A new behaviour
     is a new file/section, not an edit to the boot code or to its siblings.

   - Liskov substitution
     Every behaviour implements the same contract: `{ name, mount(), unmount() }`.
     Missing markup yields a safe no-op behaviour, so callers never have to
     special-case one module.

   - Interface segregation
     A behaviour receives the context it needs (document) through injection and
     queries only the selectors it owns — no oversized "app" object.

   - Dependency inversion
     Behaviours depend on injected context and browser APIs, not on module-level
     globals, so each can be mounted, tested or swapped independently.
   ========================================================================== */
(function () {
    'use strict';

    var FOCUSABLE = [
        'a[href]',
        'button:not([disabled])',
        'input:not([disabled])',
        'select:not([disabled])',
        'textarea:not([disabled])',
        '[tabindex]:not([tabindex="-1"])'
    ].join(', ');

    /** A behaviour with nothing to do (markup absent). Keeps the contract intact. */
    function noop(name) {
        return {
            name: name,
            mount: function () { },
            unmount: function () { }
        };
    }

    /* ----------------------------------------------------------------------
       Scroll reveal — one job: fade/slide elements in as they enter view.
       ---------------------------------------------------------------------- */
    function createScrollReveal(context) {
        var name = 'scroll-reveal';
        var doc = context.document;
        var win = doc.defaultView;
        var targets = Array.prototype.slice.call(doc.querySelectorAll('[data-reveal]'));
        var observer = null;
        var reduceMotion = Boolean(
            win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches
        );

        function stagger() {
            targets.forEach(function (element) {
                var parent = element.parentElement;
                var siblings = parent ?
                    Array.prototype.slice.call(parent.querySelectorAll('[data-reveal]')) :
                    [element];
                var index = Math.max(0, siblings.indexOf(element));
                element.style.setProperty('--reveal-delay', Math.min(index * 70, 280) + 'ms');
            });
        }

        return {
            name: name,
            mount: function () {
                if (!targets.length) return;

                stagger();

                if (reduceMotion || !('IntersectionObserver' in win)) {
                    targets.forEach(function (element) {
                        element.classList.add('is-visible');
                    });
                    return;
                }

                observer = new win.IntersectionObserver(function (entries) {
                    entries.forEach(function (entry) {
                        if (!entry.isIntersecting) return;
                        entry.target.classList.add('is-visible');
                        observer.unobserve(entry.target);
                    });
                }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });

                targets.forEach(function (element) {
                    observer.observe(element);
                });
            },
            unmount: function () {
                if (observer) {
                    observer.disconnect();
                    observer = null;
                }
            }
        };
    }

    /* ----------------------------------------------------------------------
       Sticky header — one job: flag the header once the page has scrolled.
       ---------------------------------------------------------------------- */
    function createHeaderState(context) {
        var name = 'header-state';
        var doc = context.document;
        var win = doc.defaultView;
        var header = doc.querySelector('[data-header]');
        var ticking = false;

        if (!header) return noop(name);

        function update() {
            ticking = false;
            if (win.scrollY > 8) {
                header.setAttribute('data-scrolled', '');
            } else {
                header.removeAttribute('data-scrolled');
            }
        }

        function onScroll() {
            if (ticking) return;
            ticking = true;
            win.requestAnimationFrame(update);
        }

        return {
            name: name,
            mount: function () {
                update();
                win.addEventListener('scroll', onScroll, { passive: true });
            },
            unmount: function () {
                win.removeEventListener('scroll', onScroll);
            }
        };
    }

    /* ----------------------------------------------------------------------
       Mobile menu — one job: open/close the small-screen navigation.
       ---------------------------------------------------------------------- */
    function createMobileNav(context) {
        var name = 'mobile-nav';
        var doc = context.document;
        var win = doc.defaultView;
        var toggle = doc.querySelector('[data-nav-toggle]');
        var menu = doc.querySelector('[data-mobile-menu]');
        var desktop = null;

        if (!toggle || !menu) return noop(name);

        function isOpen() {
            return toggle.getAttribute('aria-expanded') === 'true';
        }

        function setOpen(open) {
            toggle.setAttribute('aria-expanded', String(open));
            toggle.classList.toggle('is-open', open);
            if (open) {
                menu.removeAttribute('hidden');
            } else {
                menu.setAttribute('hidden', '');
            }
        }

        function onToggle() {
            setOpen(!isOpen());
        }

        // Selecting a destination should dismiss the menu it came from.
        function onMenuClick(event) {
            if (event.target.closest('a, button')) setOpen(false);
        }

        // Tapping anywhere else on the page closes it too.
        function onDocumentClick(event) {
            if (!isOpen()) return;
            if (menu.contains(event.target) || toggle.contains(event.target)) return;
            setOpen(false);
        }

        function onKeydown(event) {
            if (event.key === 'Escape' && isOpen()) {
                setOpen(false);
                toggle.focus();
            }
        }

        // The desktop breakpoint hides the toggle, so a menu left open would
        // reappear by itself when the window shrinks back.
        function onBreakpoint(event) {
            if (event.matches) setOpen(false);
        }

        return {
            name: name,
            mount: function () {
                toggle.addEventListener('click', onToggle);
                menu.addEventListener('click', onMenuClick);
                doc.addEventListener('keydown', onKeydown);
                doc.addEventListener('click', onDocumentClick);

                if (win && typeof win.matchMedia === 'function') {
                    desktop = win.matchMedia('(min-width: 860px)');
                    if (typeof desktop.addEventListener === 'function') {
                        desktop.addEventListener('change', onBreakpoint);
                    }
                }

                setOpen(false);
            },
            unmount: function () {
                toggle.removeEventListener('click', onToggle);
                menu.removeEventListener('click', onMenuClick);
                doc.removeEventListener('keydown', onKeydown);
                doc.removeEventListener('click', onDocumentClick);

                if (desktop) {
                    desktop.removeEventListener('change', onBreakpoint);
                    desktop = null;
                }
            }
        };
    }

    /* ----------------------------------------------------------------------
       FAQ accordion — one job: expand/collapse answer panels.
       ---------------------------------------------------------------------- */
    function createAccordion(context) {
        var name = 'accordion';
        var doc = context.document;
        var roots = Array.prototype.slice.call(doc.querySelectorAll('[data-accordion]'));
        var wiring = [];

        if (!roots.length) return noop(name);

        return {
            name: name,
            mount: function () {
                roots.forEach(function (root) {
                    var allowMultiple = root.hasAttribute('data-accordion-multiple');
                    var controllers = [];

                    Array.prototype.slice
                        .call(root.querySelectorAll('[data-accordion-item]'))
                        .forEach(function (item) {
                            var trigger = item.querySelector('[data-accordion-trigger]');
                            var panel = item.querySelector('[data-accordion-panel]');
                            if (!trigger || !panel) return;

                            function apply(open) {
                                trigger.setAttribute('aria-expanded', String(open));
                                item.classList.toggle('is-open', open);
                                // Keep collapsed content out of the a11y tree while it animates.
                                if (open) {
                                    panel.removeAttribute('inert');
                                } else {
                                    panel.setAttribute('inert', '');
                                }
                            }

                            var controller = { apply: apply };
                            controllers.push(controller);

                            function onClick() {
                                var willOpen = trigger.getAttribute('aria-expanded') !== 'true';
                                if (willOpen && !allowMultiple) {
                                    controllers.forEach(function (other) {
                                        if (other !== controller) other.apply(false);
                                    });
                                }
                                apply(willOpen);
                            }

                            apply(trigger.getAttribute('aria-expanded') === 'true');
                            trigger.addEventListener('click', onClick);
                            wiring.push({ trigger: trigger, handler: onClick });
                        });
                });
            },
            unmount: function () {
                wiring.forEach(function (entry) {
                    entry.trigger.removeEventListener('click', entry.handler);
                });
                wiring = [];
            }
        };
    }

    /* ----------------------------------------------------------------------
       Checkout dialog — one job: open a modal, trap focus, close cleanly.
       ---------------------------------------------------------------------- */
    function createCheckoutModal(context) {
        var name = 'checkout-modal';
        var doc = context.document;
        var modal = doc.querySelector('[data-checkout-modal]');
        var dialog = modal && modal.querySelector('[data-dialog]');

        if (!modal || !dialog) return noop(name);

        var lastFocused = null;

        function focusableItems() {
            return Array.prototype.slice
                .call(dialog.querySelectorAll(FOCUSABLE))
                .filter(function (element) {
                    return element.getClientRects().length > 0;
                });
        }

        function onKeydown(event) {
            if (event.key === 'Escape') {
                event.preventDefault();
                close();
                return;
            }

            if (event.key !== 'Tab') return;

            var items = focusableItems();
            if (!items.length) {
                event.preventDefault();
                return;
            }

            var first = items[0];
            var last = items[items.length - 1];

            if (event.shiftKey && doc.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && doc.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        }

        function isRendered(element) {
            return Boolean(
                element &&
                typeof element.getClientRects === 'function' &&
                element.getClientRects().length > 0
            );
        }

        function restoreFocus(target) {
            if (!isRendered(target) || typeof target.focus !== 'function') return false;

            target.focus({ preventScroll: true });
            return doc.activeElement === target;
        }

        function hide() {
            modal.setAttribute('hidden', '');
        }

        function open(event) {
            // A second click while the dialog is open must not stack listeners.
            if (!modal.hasAttribute('hidden')) return;

            // The click is delegated to the document, so the opener is the
            // closest button — not the document (event.currentTarget).
            lastFocused =
                (event && event.target && event.target.closest('[data-open-checkout]')) ||
                doc.activeElement;
            modal.removeAttribute('hidden');
            doc.body.classList.add('has-modal');

            var first = focusableItems()[0] || dialog;
            first.focus({ preventScroll: true });

            doc.addEventListener('keydown', onKeydown);
        }

        function close() {
            doc.body.classList.remove('has-modal');
            doc.removeEventListener('keydown', onKeydown);

            // The opener can be gone by now (a link inside the mobile menu),
            // so fall back to a visible one instead of dropping focus on <body>.
            var target = lastFocused;
            if (!isRendered(target)) {
                target = Array.prototype.slice
                    .call(doc.querySelectorAll('[data-open-checkout]'))
                    .filter(isRendered)[0] || null;
            }
            lastFocused = null;

            // Focus the opener while the dialog still exists; hiding it in the
            // same task makes the browser reset focus to <body> afterwards.
            if (!restoreFocus(target)) {
                hide();
                return;
            }

            var win = doc.defaultView;
            if (win && typeof win.requestAnimationFrame === 'function') {
                win.requestAnimationFrame(hide);
            } else {
                hide();
            }
        }

        function onClick(event) {
            var opener = event.target.closest('[data-open-checkout]');
            if (opener) {
                event.preventDefault();
                open(event);
                return;
            }

            var closer = event.target.closest('[data-close-checkout]');
            if (closer) {
                event.preventDefault();
                close();
            }
        }

        return {
            name: name,
            mount: function () {
                doc.addEventListener('click', onClick);
            },
            unmount: function () {
                doc.removeEventListener('click', onClick);
                doc.removeEventListener('keydown', onKeydown);
                doc.body.classList.remove('has-modal');
                hide();
            }
        };
    }

    /* ----------------------------------------------------------------------
       Composition root — assembles the app from behaviour factories only.
       ---------------------------------------------------------------------- */
    function createApp(context, factories) {
        var mounted = [];

        return {
            mount: function () {
                factories.forEach(function (factory) {
                    var behaviour = factory(context);
                    if (behaviour && typeof behaviour.mount === 'function') {
                        behaviour.mount();
                        mounted.push(behaviour);
                    }
                });
                return this;
            },
            unmount: function () {
                while (mounted.length) {
                    var behaviour = mounted.pop();
                    if (behaviour && typeof behaviour.unmount === 'function') {
                        behaviour.unmount();
                    }
                }
                return this;
            }
        };
    }

    /* ----------------------------------------------------------------------
       Boot
       ---------------------------------------------------------------------- */
    var doc = document;

    // Reveal styles only apply when JS is running (progressive enhancement).
    doc.documentElement.classList.add('js');

    var context = {
        document: doc,
        window: doc.defaultView
    };

    var app = createApp(context, [
        createScrollReveal,
        createHeaderState,
        createMobileNav,
        createAccordion,
        createCheckoutModal
    ]);

    if (doc.readyState === 'loading') {
        doc.addEventListener('DOMContentLoaded', function () {
            app.mount();
        }, { once: true });
    } else {
        app.mount();
    }

    // Exposed for reuse and for adding behaviours without touching this file.
    context.window.SweetCrumbs = {
        createApp: createApp,
        createScrollReveal: createScrollReveal,
        createHeaderState: createHeaderState,
        createMobileNav: createMobileNav,
        createAccordion: createAccordion,
        createCheckoutModal: createCheckoutModal,
        app: app
    };
})();
