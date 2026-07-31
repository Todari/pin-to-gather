FROM alpine:3.21

RUN apk add --no-cache ca-certificates

COPY pin-to-gather-server /usr/local/bin/pin-to-gather-server

USER 65532:65532
EXPOSE 8080

ENTRYPOINT ["/usr/local/bin/pin-to-gather-server"]
