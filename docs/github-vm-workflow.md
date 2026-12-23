# GitHub và máy ảo phối hợp thế nào

Điểm mấu chốt: **mọi kết nối đều do máy ảo chủ động gọi ra**. GitHub không biết địa chỉ máy ảo, không giữ key của máy ảo, và máy ảo không mở cổng nào cho GitHub.

```mermaid
flowchart TB
    subgraph VM1["Máy ảo: Hermes"]
        T["Timer 30 phút<br/>đổi private key lấy token 1 giờ"]
        H["Hermes sửa code<br/>trong sandbox"]
        T -->|token ngắn hạn| H
    end

    subgraph GH["GitHub"]
        PR["Pull request<br/>fix/FB-12"]
        CI{"CI<br/>lint, test, docker build"}
        M["Bạn duyệt<br/>và merge"]
        REL["Release<br/>test lại, build image"]
        REG[("GHCR<br/>image :main và :mã commit")]
        PR --> CI
        CI -->|xanh| M
        M -->|main đổi| REL
        REL -->|push| REG
    end

    subgraph VM2["Máy ảo: deployer"]
        P["Timer mỗi phút<br/>kéo image :main"]
        N{"Image mới?"}
        UP["Chạy bản mới"]
        HC{"/health ổn<br/>trước khi hết giờ?"}
        OK["Ghi nhớ bản tốt<br/>báo Slack: đã deploy"]
        BAD["Đánh dấu image hỏng<br/>chạy lại bản cũ<br/>báo Slack: thất bại"]
        P --> N
        N -->|không| Z["Chờ lần sau"]
        N -->|có| UP --> HC
        HC -->|có| OK
        HC -->|không| BAD
    end

    H -->|push nhánh, mở PR| PR
    CI -.->|đỏ: Hermes đọc log, sửa tối đa 2 lần| H
    REG -.->|máy ảo kéo về| P

    classDef human fill:#1240e0,color:#fff,stroke:#1240e0
    class M human
```

Ô xanh đậm là bước cần người làm. Người viết code tay cũng đi từ bước "Pull request" như Hermes.

## Ai có quyền gì

| Ai | Dùng key nào | Làm được | Không làm được |
|---|---|---|---|
| Hermes | Token GitHub App, hết hạn sau 1 giờ | Push nhánh, mở PR, đọc CI | Tự approve PR của mình, sửa `.github/workflows` |
| GitHub Actions | `GITHUB_TOKEN` của từng lần chạy | Đọc code; Release được đẩy image | Vào máy ảo |
| Deployer | Không cần key GitHub | Kéo image từ GHCR | Đụng vào repo |

Nhánh `main` cần CI `test` xanh và 1 approval. Quy tắc này chưa áp dụng cho admin, nên chủ repo vẫn merge được PR của chính mình.

## Merge chỉ cập nhật app

| Bạn đổi | Cách lên máy ảo |
|---|---|
| `src/`, `web/`, `Dockerfile`, `package.json` | Tự động sau khi merge |
| `deploy/`, `hermes/`, key trong `env/` | Commit thay đổi rồi chạy `./deploy/vm-up.sh` từ máy Mac |

## Xem từng chặng

| Chặng | Lệnh |
|---|---|
| PR, CI, Release | `./vm.sh prs` |
| Máy ảo đã deploy chưa | `./vm.sh log-deploy` |
| App và token GitHub | `./vm.sh status` |

Phần Slack của luồng này: [slack-workflow.md](slack-workflow.md).
