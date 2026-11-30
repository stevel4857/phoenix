/* Adds a note that is not in the HTML file, so Visual Edit can mark it as not editable. */
(function () {
    const slot = document.querySelector(".generated-slot");
    if (!slot) {
        return;
    }
    const note = document.createElement("p");
    note.className = "generated-note";
    note.textContent = "This note is added by JavaScript. It is not in the HTML file, so Visual Edit will not change it.";
    slot.appendChild(note);
}());
