package com.globallcloud.mobile;

import java.net.URI;
import java.net.URLDecoder;
import java.util.Locale;

/** A scan becomes a proposed tracking number. It is never opened as a URL. */
final class TrackCode {
    static String read(String raw) {
        if (raw == null || raw.length() > 1024) return "";
        raw = raw.trim();
        if (raw.toLowerCase(Locale.ROOT).startsWith("https://")) {
            try {
                URI url = new URI(raw);
                if (!"globallcloud.com".equalsIgnoreCase(url.getHost()) &&
                    !"www.globallcloud.com".equalsIgnoreCase(url.getHost())) return "";
                if (url.getRawUserInfo()!=null || (url.getPort()!=-1 && url.getPort()!=443) ||
                    !("/".equals(url.getPath()) || "".equals(url.getPath())) || url.getRawQuery()==null)
                    return "";
                String code=null;
                for (String term:url.getRawQuery().split("&")) {
                    String[] pair=term.split("=",2);
                    if (pair.length==2 && pair[0].matches("track|tracking|id")) {
                        if (code!=null) return "";
                        code=URLDecoder.decode(pair[1],"UTF-8");
                    }
                }
                if (code==null) return "";
                raw=code.trim();
            } catch (Exception badLink) { return ""; }
        }
        StringBuilder plain=new StringBuilder();
        for (char c:raw.toCharArray()) {
            int n=Character.digit(c,10);
            if (n>=0) plain.append(n);
            else plain.append(c);
        }
        String value=plain.toString();
        return value.matches("[A-Za-z0-9][A-Za-z0-9_.-]{0,127}") ? value : "";
    }

    static boolean privateCode(String number) {
        return number.matches("(?i)GC-?[0-9]{1,6}");
    }

    static int progress(String state, int index) {
        return progress(state,index,false);
    }

    static int progress(String state, int index, boolean hasDeliveryDate) {
        String key=state==null?"":state.trim().toLowerCase(Locale.ROOT);
        if (key.matches("cancelled|canceled")) return -1;
        // A delivery proof advances the step and date without necessarily
        // changing shipments.status. Match public-track's completion signals.
        if (index>=5 || hasDeliveryDate || key.matches("delivered|completed")) return 3;
        if (key.matches("pending|created|booked|received_origin|received|at_warehouse|stored|verified|ready")) return 0;
        if (key.matches("in_transit|departed|picked_up|at_transit_hub|arrived_hub|customs")) return 1;
        if (key.matches("out_for_delivery|arrived")) return 2;
        return index==4?2:index>=1 && index<=3?1:-2;
    }
}
