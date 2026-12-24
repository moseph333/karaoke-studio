/* A tick for the host screen that does not depend on the page's own timers. */
setInterval(() => postMessage(0), 250);
