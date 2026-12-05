/* ==========================================================================
   Bare & Gloss — page behaviours
   --------------------------------------------------------------------------
   Design notes (SOLID):

   - Single responsibility
     Each behaviour does exactly one job: revealing sections, tracking the sticky
     header, toggling the mobile menu, running the accordion, opening a dialog,
     pointing the buy button at a package, keeping the mobile buy bar reachable,
     or posting a sample signup. Nothing reaches into another behaviour's DOM.

   - Open / closed
     `createApp` boots whatever behaviour factories it is given. A new behaviour
     is a new factory, not an edit to the boot code or to its siblings.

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

    /* ----------------------------------------------------------------------
       Settings — the one place to change what the page sells and where it
       sends people. Empty values are safe defaults: the page then falls back
       to its static links and hides the parts that need live data.
       ---------------------------------------------------------------------- */
    var CONFIG = {
        // Gumroad product permalink, e.g. 'https://yourname.gumroad.com/l/bareandgloss'.
        // When set, "Continue to Gumroad" opens that product's checkout overlay.
        checkoutUrl: '',

        // Permalink for the bundle (PDF + printable recipe cards). When set the
        // dialog offers both packages; when empty the bundle stays hidden.
        bundleUrl: '',

        // Form endpoint (Formspree, Buttondown, Loops, …) for the free sample
        // email. When empty the sample section only offers the direct download.
        sampleEndpoint: '',

        // Real buyers in the last 7 days. 0 keeps the live badge hidden.
        buyersThisWeek: 0
    };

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
       Dialog — one job: open a modal, trap focus, close cleanly. Shared by
       every dialog so the open/close contract cannot drift between them.
       ---------------------------------------------------------------------- */
    function createDialog(context, options) {
        var name = options.name;
        var doc = context.document;
        var modal = doc.querySelector(options.root);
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

        function open(event) {
            // A second click while the dialog is open must not stack listeners.
            if (!modal.hasAttribute('hidden')) return;

            // The click is delegated to the document, so the opener is the
            // closest trigger — not the document (event.currentTarget).
            lastFocused =
                (event && event.target && event.target.closest(options.open)) ||
                doc.activeElement;

            if (typeof options.beforeOpen === 'function') options.beforeOpen(modal);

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
                    .call(doc.querySelectorAll(options.open))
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
            var opener = event.target.closest(options.open);
            if (opener) {
                event.preventDefault();
                open(event);
                return;
            }

            var closer = event.target.closest(options.close);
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
       Checkout dialog — one job: open the checkout dialog.
       ---------------------------------------------------------------------- */
    function createCheckoutModal(context) {
        return createDialog(context, {
            name: 'checkout-modal',
            root: '[data-checkout-modal]',
            open: '[data-open-checkout]',
            close: '[data-close-checkout]'
        });
    }

    /* ----------------------------------------------------------------------
       Checkout packages — one job: point the buy button at the chosen plan.
       ---------------------------------------------------------------------- */
    function createCheckoutPlans(context) {
        var name = 'checkout-plans';
        var doc = context.document;
        var plans = doc.querySelector('[data-bundle]');
        var link = doc.querySelector('[data-checkout-link]');
        var label = doc.querySelector('[data-checkout-label]');

        if (!plans || !link || !label) return noop(name);

        var options = Array.prototype.slice.call(plans.querySelectorAll('[data-plan]'));
        var chosenPlan = 'book';
        var source = 'page';

        // Gumroad opens its payment overlay when the permalink asks for it.
        function urlFor(plan) {
            var base = plan === 'bundle' && CONFIG.bundleUrl ? CONFIG.bundleUrl : CONFIG.checkoutUrl;
            if (!base) return null;

            // The UTM tags are what let a sale in Gumroad's dashboard point
            // back at the button that sent it, so they travel with the flag.
            var params = { wanted: 'true', utm_source: source, utm_medium: 'checkout' };
            var query = Object.keys(params).map(function (key) {
                return key + '=' + encodeURIComponent(params[key]);
            }).join('&');

            return base + (base.indexOf('?') === -1 ? '?' : '&') + query;
        }

        function select(plan) {
            var chosen = plan === 'bundle' && CONFIG.bundleUrl ? 'bundle' : 'book';
            var price = '$4.99';

            chosenPlan = chosen;

            options.forEach(function (option) {
                var isChosen = option.getAttribute('data-plan') === chosen;
                option.setAttribute('aria-pressed', String(isChosen));

                if (isChosen && option.getAttribute('data-price')) {
                    price = option.getAttribute('data-price');
                }
            });

            var url = urlFor(chosen);
            if (url) link.href = url;

            label.textContent = 'Continue to Gumroad — ' + price;
        }

        function onClick(event) {
            var option = event.target.closest('[data-plan]');
            if (!option) return;
            select(option.getAttribute('data-plan'));
        }

        // Remember which button opened the dialog so the checkout link can carry
        // its name into Gumroad's dashboard.
        function onOpenClick(event) {
            var opener = event.target.closest('[data-open-checkout]');
            if (!opener) return;

            var next = opener.getAttribute('data-checkout-source');
            if (!next || next === source) return;

            source = next;
            select(chosenPlan);
        }

        return {
            name: name,
            mount: function () {
                doc.addEventListener('click', onOpenClick, true);

                // The bundle needs its own permalink before it can be offered.
                if (!CONFIG.bundleUrl) {
                    plans.setAttribute('hidden', '');
                    select('book');
                    return;
                }

                plans.removeAttribute('hidden');
                plans.addEventListener('click', onClick);
                select('book');
            },
            unmount: function () {
                doc.removeEventListener('click', onOpenClick, true);
                plans.removeEventListener('click', onClick);
            }
        };
    }

    /* ----------------------------------------------------------------------
       Sticky buy bar — one job: keep the price reachable while scrolling on
       small screens, where the header CTA has left the viewport.
       ---------------------------------------------------------------------- */
    function createBuyBar(context) {
        var name = 'buy-bar';
        var doc = context.document;
        var win = doc.defaultView;
        var bar = doc.querySelector('[data-buy-bar]');
        var hero = doc.querySelector('#top');

        if (!bar || !hero || !win || typeof win.matchMedia !== 'function') return noop(name);

        var compact = win.matchMedia('(max-width: 859px)');
        var ticking = false;
        var shown = false;

        function apply() {
            var passed = hero.getBoundingClientRect().bottom < 0;
            var next = compact.matches && passed;

            if (next === shown) return;
            shown = next;

            if (next) {
                bar.removeAttribute('hidden');
            } else {
                bar.setAttribute('hidden', '');
            }

            doc.body.classList.toggle('has-buy-bar', next);
        }

        function onScroll() {
            if (ticking) return;
            ticking = true;

            win.requestAnimationFrame(function () {
                ticking = false;
                apply();
            });
        }

        return {
            name: name,
            mount: function () {
                apply();
                win.addEventListener('scroll', onScroll, { passive: true });
                win.addEventListener('resize', onScroll, { passive: true });

                if (typeof compact.addEventListener === 'function') {
                    compact.addEventListener('change', onScroll);
                }
            },
            unmount: function () {
                win.removeEventListener('scroll', onScroll);
                win.removeEventListener('resize', onScroll);

                if (typeof compact.removeEventListener === 'function') {
                    compact.removeEventListener('change', onScroll);
                }

                bar.setAttribute('hidden', '');
                doc.body.classList.remove('has-buy-bar');
            }
        };
    }

    /* ----------------------------------------------------------------------
       Live buyers badge — one job: show this week's real buyer count, and
       stay hidden until CONFIG.buyersThisWeek is set.
       ---------------------------------------------------------------------- */
    function createBuyersBadge(context) {
        var name = 'buyers-badge';
        var doc = context.document;
        var badge = doc.querySelector('[data-buyers]');
        var text = badge && badge.querySelector('[data-buyers-text]');
        var count = Math.max(0, Number(CONFIG.buyersThisWeek) || 0);

        if (!badge || !text || count < 1) return noop(name);

        text.textContent = count + (count === 1 ? ' reader bought the book this week' : ' readers bought the book this week');

        return {
            name: name,
            mount: function () {
                badge.removeAttribute('hidden');
            },
            unmount: function () {
                badge.setAttribute('hidden', '');
            }
        };
    }

    /* ----------------------------------------------------------------------
       Sample signup — one job: post an email address to the newsletter form
       endpoint, and stay hidden until CONFIG.sampleEndpoint is set.
       ---------------------------------------------------------------------- */
    function createSampleForm(context) {
        var name = 'sample-form';
        var doc = context.document;
        var form = doc.querySelector('[data-sample-form]');
        var status = form && form.querySelector('[data-sample-status]');

        if (!form || !status || !CONFIG.sampleEndpoint) return noop(name);

        function onSubmit(event) {
            event.preventDefault();

            var field = form.querySelector('input[type="email"]');
            if (!field) return;

            if (typeof form.reportValidity === 'function' && !form.reportValidity()) return;

            var email = field.value.trim();
            var button = form.querySelector('button[type="submit"]');

            if (button) button.disabled = true;
            status.removeAttribute('data-state');
            status.textContent = 'Sending…';

            fetch(CONFIG.sampleEndpoint, {
                method: 'POST',
                headers: {
                    'Accept': 'application/json',
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ email: email, source: 'bare-and-gloss-free-sample' })
            }).then(function (response) {
                if (!response.ok) throw new Error('Signup failed: ' + response.status);

                form.reset();
                status.setAttribute('data-state', 'ok');
                status.textContent = 'Sent — check ' + email + ' for your sample PDF.';
            }).catch(function () {
                status.setAttribute('data-state', 'error');
                status.textContent = "That didn't send. Try again, or use the download link above.";
            }).then(function () {
                if (button) button.disabled = false;
            });
        }

        return {
            name: name,
            mount: function () {
                form.removeAttribute('hidden');
                form.addEventListener('submit', onSubmit);
            },
            unmount: function () {
                form.removeEventListener('submit', onSubmit);
                form.setAttribute('hidden', '');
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
        createCheckoutModal,
        createCheckoutPlans,
        createBuyBar,
        createBuyersBadge,
        createSampleForm
    ]);

    if (doc.readyState === 'loading') {
        doc.addEventListener('DOMContentLoaded', function () {
            app.mount();
        }, { once: true });
    } else {
        app.mount();
    }

    // Exposed for reuse and for adding behaviours without touching this file.
    context.window.BareAndGloss = {
        config: CONFIG,
        createApp: createApp,
        createScrollReveal: createScrollReveal,
        createHeaderState: createHeaderState,
        createMobileNav: createMobileNav,
        createAccordion: createAccordion,
        createDialog: createDialog,
        createCheckoutModal: createCheckoutModal,
        createCheckoutPlans: createCheckoutPlans,
        createBuyBar: createBuyBar,
        createBuyersBadge: createBuyersBadge,
        createSampleForm: createSampleForm,
        app: app
    };
})();
