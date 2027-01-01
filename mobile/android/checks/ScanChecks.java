package com.globallcloud.mobile;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.MultiFormatWriter;
import com.google.zxing.common.BitMatrix;
import java.util.Objects;

public final class ScanChecks {
    static void expect(Object value,Object expected) {
        if (!Objects.equals(value,expected)) throw new AssertionError("expected "+expected+" got "+value);
    }
    public static void main(String[] args) throws Exception {
        expect(TrackCode.read("  QT١٢٣٤۶۷ "),"QT123467");
        expect(TrackCode.read("https://globallcloud.com/?track=GC-2027-TEST9000#track"),"GC-2027-TEST9000");
        for (String reject:new String[]{"https://globallcloud.com.evil.invalid/?track=OK","https://globallcloud.com@invalid.test/?id=OK",
            "http://globallcloud.com/?id=OK","javascript:alert(1)","https://globallcloud.com/?id=1&track=2",
            "https://globallcloud.com/?id=123%0Afoo","GC/42","https://globallcloud.com:44/?id=1324",
            "https://globallcloud.com/other?id=12","1".repeat(129)}) expect(TrackCode.read(reject),"");
        expect(TrackCode.privateCode("gc-340"),true);
        expect(TrackCode.privateCode("GC-2027-TEST9000"),false);
        expect(TrackCode.progress("cancelled",2),-1);
        expect(TrackCode.progress("cancelled",5),-1);
        expect(TrackCode.progress("canceled",5),-1);
        for (String stale:new String[]{"pending","received_origin","in_transit","at_transit_hub","customs","arrived","out_for_delivery"}) {
            expect(TrackCode.progress(stale,5),3);
            expect(TrackCode.progress(stale,2,true),3);
        }
        expect(TrackCode.progress("cancelled",5,true),-1);
        expect(TrackCode.progress("canceled",2,true),-1);
        expect(TrackCode.progress("",0),-2);
        expect(TrackCode.progress("",5),3);
        expect(TrackCode.progress("invalid",-1),-2);
        expect(TrackCode.progress("in_transit",6),3);
        expect(TrackCode.progress("customs",3),1);
        expect(TrackCode.progress("out_for_delivery",4),2);
        expect(TrackCode.progress("stored",0),0);
        expect(TrackCode.progress("completed",0),3);
        BarcodeReader scanner=new BarcodeReader();
        for (BarcodeFormat format:new BarcodeFormat[]{BarcodeFormat.CODE_128,BarcodeFormat.QR_CODE,BarcodeFormat.EAN_13,BarcodeFormat.CODE_39}) {
            String plain=switch(format) {
                case EAN_13 -> "4006381333931";
                case CODE_128 -> "JTE000987600123";
                case CODE_39 -> "GC-2027-TEST9000";
                default -> "https://globallcloud.com/?track=GC-2027-TEST9000";
            };
            BitMatrix m=new MultiFormatWriter().encode(plain,format,800,format==BarcodeFormat.QR_CODE?800:256);
            for (int i=0;i<4;i++) {
                m.rotate90();
                int w=m.getWidth(),h=m.getHeight(),stride=w+20;
                byte[] sample=new byte[stride*h-20];
                for (int y=0;y<h;y++) for (int x=0;x<w;x++) sample[y*stride+x]=(byte)(m.get(x,y)?22:220);
                expect(scanner.read(sample,w,h,stride),plain);
            }
        }
        expect(scanner.read(new byte[120],200,30,200),null);
        System.out.println("Native labels passed: 4 barcode formats x 4 rotations, padded rows, digit normalization, links, private codes and shipping progress.");
    }
}
