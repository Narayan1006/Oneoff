package com.oneoff;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class OneOffApplication {

    public static void main(String[] args) {
        SpringApplication.run(OneOffApplication.class, args);
    }
}
