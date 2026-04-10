export default function StatusMessage({ type = 'info', message }) {
    const icons = {
        info: 'ℹ️',
        success: '✅',
        error: '❌',
        warning: '⚠️'
    }

    return (
        <div className={`status-message status-message--${type}`}>
            <span className="status-message__icon">{icons[type]}</span>
            <span>{message}</span>
        </div>
    )
}
