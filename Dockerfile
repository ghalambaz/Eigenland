FROM node:22-alpine AS ui
WORKDIR /ui
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web ./
# The number next to the app name, see Makefile.
ARG VERSION=dev
RUN VITE_VERSION=$VERSION npm run build

FROM golang:1.27-alpine AS app
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd cmd
COPY internal internal
# The cache keeps compiled packages, so only changed code is compiled again.
RUN --mount=type=cache,target=/root/.cache/go-build CGO_ENABLED=0 go build -o /eigenland ./cmd/eigenland

FROM alpine:3
RUN apk add --no-cache ca-certificates && adduser -D eigenland
USER eigenland
COPY --from=app /eigenland /eigenland
COPY --from=ui /ui/dist /ui
ENV UI_DIR=/ui LISTEN=0.0.0.0:9090
CMD ["/eigenland"]
