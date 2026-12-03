function openModal() {
    document.getElementById('checkoutModal').style.display = 'flex';
}
function closeModal() {
    document.getElementById('checkoutModal').style.display = 'none';
}
window.onclick = function (event) {
    const modal = document.getElementById('checkoutModal');
    if (event.target === modal) {
        closeModal();
    }
};