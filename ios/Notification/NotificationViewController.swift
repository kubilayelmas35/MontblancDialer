import UIKit
import UserNotifications
import UserNotificationsUI

class NotificationViewController: UIViewController, UNNotificationContentExtension {
    private let leftLabel = UILabel()
    private let rightLabel = UILabel()
    private let caps = UIStackView()
    private let colors: [String: UIColor] = [
        "live": UIColor(red: 0.133, green: 0.773, blue: 0.369, alpha: 1),
        "calling": UIColor(red: 0.976, green: 0.451, blue: 0.086, alpha: 1),
        "today": UIColor(red: 0.024, green: 0.714, blue: 0.831, alpha: 1),
        "pick": UIColor(red: 0.659, green: 0.333, blue: 0.969, alpha: 1),
        "book": UIColor(red: 0.145, green: 0.388, blue: 0.922, alpha: 1),
        "move": UIColor(red: 0.918, green: 0.702, blue: 0.031, alpha: 1),
    ]

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .clear
        leftLabel.font = .systemFont(ofSize: 22, weight: .bold)
        rightLabel.font = .systemFont(ofSize: 22, weight: .bold)
        leftLabel.textAlignment = .center
        rightLabel.textAlignment = .center
        caps.axis = .horizontal
        caps.spacing = 6
        caps.alignment = .center
        let row = UIStackView(arrangedSubviews: [leftLabel, caps, rightLabel])
        row.axis = .horizontal
        row.alignment = .center
        row.spacing = 12
        row.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(row)
        NSLayoutConstraint.activate([
            row.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 8),
            row.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -8),
            row.topAnchor.constraint(equalTo: view.topAnchor, constant: 4),
            row.bottomAnchor.constraint(equalTo: view.bottomAnchor, constant: -4),
            leftLabel.widthAnchor.constraint(greaterThanOrEqualToConstant: 28),
            rightLabel.widthAnchor.constraint(greaterThanOrEqualToConstant: 28),
        ])
    }

    func didReceive(_ notification: UNNotification) {
        let info = notification.request.content.userInfo
        leftLabel.text = (info["left"] as? String) ?? "–"
        rightLabel.text = (info["right"] as? String) ?? "–"
        caps.arrangedSubviews.forEach { $0.removeFromSuperview() }
        let names = ((info["caps"] as? String) ?? "").split(separator: ",").map(String.init)
        for name in names {
            let pill = UIView()
            pill.backgroundColor = colors[name] ?? .systemBlue
            pill.layer.cornerRadius = 4
            pill.translatesAutoresizingMaskIntoConstraints = false
            pill.widthAnchor.constraint(equalToConstant: 7).isActive = true
            pill.heightAnchor.constraint(equalToConstant: 16).isActive = true
            caps.addArrangedSubview(pill)
        }
    }
}
